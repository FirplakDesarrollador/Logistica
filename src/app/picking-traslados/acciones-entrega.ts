"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, type Db } from "@/lib/supabase/servicio";
import { asegurarTasaPruebas, crearTransferencia, escrituraPermitida } from "@/lib/sap/escritura.ts";
import { redondear } from "@/lib/picking-traslados/consolidar";
import { leerAlmacenPlantas } from "@/lib/picking-traslados/datos";
import { aBytea, cifrarFirma, pngDesdeDataUrl } from "@/lib/picking-traslados/firma";
import { buscarTransferenciaPorMarca, olvidarSolicitudes } from "@/lib/picking-traslados/sap";
import { cerrarEscritura, error, registrarEscritura, sapRespondio, textoError, UUID, validar, type EstadoAccion } from "@/lib/picking-traslados/servidor";
import { marcaEntregaSap, RUTA_PICKING, type Receptor } from "@/lib/picking-traslados/types";

// Entrega con firma (ficha, «Entrega y firma»): quien recibe se elige de los empleados activos de las plantas del
// almacén de destino, firma en pantalla y la firma se guarda cifrada. Con la firma, la app crea en SAP una
// transferencia de stock por solicitud, basada en ella, con las cantidades entregadas.

type LineaBd = { id: number; solicitud_entry: number; solicitud_num: number; solicitud_linea: number; item_code: string; unidad: string | null; hacia_almacen: string; cantidad_separada: number | null };

/** Empleados activos de las plantas indicadas, por nombre (para elegir quién recibe). */
export async function buscarReceptores(texto: string, plantas: string[]): Promise<Receptor[]> {
  if (!(await getSessionUser()) || !(await tienePermiso("picking-traslados.entregar"))) return [];
  const supabase = await createClient();
  const { data, error: e } = await supabase.rpc("picking_empleados_activos", {
    p_buscar: texto.trim().slice(0, 80) || null,
    p_plantas: plantas.length ? plantas.slice(0, 30) : null,
  });
  if (e) {
    console.error("No se pudieron buscar empleados", e.code, e.message);
    return [];
  }
  return (data ?? []) as Receptor[];
}

/** Valida que quien recibe sea de una planta de cada almacén de destino. Devuelve el motivo si no puede recibir. */
function motivoNoPuedeRecibir(receptor: Receptor, destinos: string[], plantasPorAlmacen: Map<string, string[]>): string | null {
  for (const almacen of destinos) {
    const plantas = plantasPorAlmacen.get(almacen) ?? [];
    if (!plantas.length) return `El almacén ${almacen} no tiene plantas asignadas en el catálogo; nadie puede recibir ahí hasta configurarlo en «Pasillos y almacenes».`;
    if (!receptor.planta || !plantas.includes(receptor.planta)) {
      return `${receptor.nombre} es de ${receptor.planta ?? "una planta sin registrar"} y la mercancía va a ${almacen} (${plantas.join(", ")}). No puede recibirla.`;
    }
  }
  return null;
}

/** Crea en SAP las transferencias que falten de una entrega (una por solicitud); verifica antes para no duplicar. */
async function crearTransferencias(db: Db, entregaId: number, listaId: number, compania: string, email: string, desde: string): Promise<{ ok: number; fallas: string[] }> {
  const { data } = await db.from("picking_lineas").select("solicitud_entry, solicitud_num, solicitud_linea, cantidad_entregada").eq("lista_id", listaId);
  const porSolicitud = new Map<number, { num: number; lineas: { linea: number; cantidad: number }[] }>();
  for (const l of (data ?? []) as { solicitud_entry: number; solicitud_num: number; solicitud_linea: number; cantidad_entregada: number | null }[]) {
    const q = Number(l.cantidad_entregada ?? 0);
    if (q <= 0) continue;
    const s = porSolicitud.get(l.solicitud_entry) ?? { num: l.solicitud_num, lineas: [] };
    s.lineas.push({ linea: l.solicitud_linea, cantidad: q });
    porSolicitud.set(l.solicitud_entry, s);
  }

  const marca = `${marcaEntregaSap(entregaId)}.`;
  let ok = 0;
  const fallas: string[] = [];
  for (const [entry, s] of porSolicitud) {
    const clave = `transferencia.crear:entrega:${entregaId}:solicitud:${entry}`;
    const { data: previa } = await db.from("sap_escrituras").select("estado").eq("clave", clave).maybeSingle();
    if (previa?.estado === "ok") { ok++; continue; }
    const escrituraId = await registrarEscritura(db, { operacion: "transferencia.crear", clave, compania, referencia: { entrega: entregaId, lista: listaId, solicitud: entry, solicitud_num: s.num }, email });
    try {
      // Si una respuesta anterior se perdió, la transferencia puede existir: se busca por la marca antes de crearla.
      const existente = previa ? await buscarTransferenciaPorMarca(marca, s.num, desde) : null;
      const doc = existente ?? await crearTransferencia({ solicitudEntry: entry, comentario: marca, lineas: s.lineas });
      await cerrarEscritura(db, escrituraId, { ok: true, docEntry: doc.DocEntry, docNum: doc.DocNum });
      ok++;
    } catch (e) {
      await cerrarEscritura(db, escrituraId, { ok: false, error: textoError(e), pendiente: !sapRespondio(e) });
      fallas.push(`Solicitud ${s.num}: ${textoError(e)}`);
    }
  }
  if (fallas.length === 0) await db.from("picking_listas").update({ estado: "entregada" }).eq("id", listaId);
  return { ok, fallas };
}

async function tasaPruebas(db: Db, compania: string, email: string) {
  const r = await asegurarTasaPruebas();
  if (r?.cargada) {
    const id = await registrarEscritura(db, { operacion: "tasa.pruebas", clave: `tasa.pruebas:${compania}:${r.fecha}`, compania, referencia: { fecha: r.fecha, moneda: "USD", tasa: r.tasa }, email });
    await cerrarEscritura(db, id, { ok: true, docEntry: 0 });
  }
}

// ===== Registrar la entrega con firma =====

export async function registrarEntrega(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.entregar");
  if ("estado" in v) return v;
  const listaId = Number(formData.get("lista"));
  const clave = String(formData.get("clave") ?? "");
  const receptorId = Number(formData.get("receptor"));
  const observaciones = String(formData.get("observaciones") ?? "").replace(/\s+/g, " ").trim().slice(0, 1000) || null;
  if (!Number.isInteger(listaId)) return error("No se identificó el picking.");
  if (!UUID.test(clave)) return error("No se pudo identificar la entrega. Recarga la página.");
  if (!Number.isInteger(receptorId) || receptorId <= 0) return error("Elige quién recibe.");

  const db = createServiceClient();
  const compania = escrituraPermitida().compania;
  const { data: repetida } = await db.from("picking_entregas").select("id").eq("clave_idempotencia", clave).maybeSingle();
  if (repetida) redirect(`${RUTA_PICKING}/historial/${repetida.id}`);

  const { data: lista } = await db.from("picking_listas").select("id, estado, compania").eq("id", listaId).maybeSingle();
  if (!lista) return error("El picking no existe.");
  if (lista.compania !== compania) return error(`Este picking es de la compañía ${lista.compania}.`);
  if (lista.estado !== "separada") return error(lista.estado === "generada" ? "Primero confirma lo separado." : "Este picking ya no se puede entregar.");
  const { data: previa } = await db.from("picking_entregas").select("id").eq("lista_id", listaId).maybeSingle();
  if (previa) redirect(`${RUTA_PICKING}/historial/${previa.id}`);

  // Quien recibe: empleado activo (con la sesión, la función exige el permiso «entregar»).
  const supabase = await createClient();
  const { data: emp } = await supabase.rpc("picking_empleado", { p_id: receptorId });
  const receptor = ((emp ?? []) as Receptor[])[0];
  if (!receptor) return error("La persona elegida no está activa en empleados. Elige a otra persona.");

  // Cantidades entregadas por artículo, repartidas entre sus líneas sin pasar lo separado de cada una.
  const { data: filas } = await db.from("picking_lineas")
    .select("id, solicitud_entry, solicitud_num, solicitud_linea, item_code, unidad, hacia_almacen, cantidad_separada").eq("lista_id", listaId)
    .order("solicitud_entry").order("solicitud_linea");
  const lineas = (filas ?? []) as LineaBd[];
  const porArticulo = new Map<string, LineaBd[]>();
  for (const l of lineas) {
    const k = `${l.item_code}|${l.unidad ?? ""}`;
    porArticulo.set(k, [...(porArticulo.get(k) ?? []), l]);
  }
  const entregada = new Map<number, number>();
  for (const [k, ls] of porArticulo) {
    const separado = redondear(ls.reduce((s, l) => s + Number(l.cantidad_separada ?? 0), 0));
    if (separado === 0) { ls.forEach((l) => entregada.set(l.id, 0)); continue; }
    const texto = String(formData.get(`q:${k}`) ?? "").replace(",", ".").trim();
    const q = Number(texto);
    const codigo = k.split("|")[0];
    if (texto === "" || !Number.isFinite(q) || q < 0) return error(`Escribe la cantidad entregada de ${codigo} (0 si no se entregó).`);
    if (q > separado + 1e-6) return error(`La cantidad entregada de ${codigo} (${q}) supera lo separado (${separado}).`);
    let resto = q;
    for (const l of ls) {
      const c = Math.min(Number(l.cantidad_separada ?? 0), resto);
      entregada.set(l.id, redondear(c));
      resto -= c;
    }
  }
  const conEntrega = lineas.filter((l) => (entregada.get(l.id) ?? 0) > 0);
  if (!conEntrega.length) return error("No hay nada entregado. Escribe al menos una cantidad.");

  // Regla: quien recibe debe ser de la planta del almacén de destino.
  const destinos = [...new Set(conEntrega.map((l) => l.hacia_almacen))];
  const motivo = motivoNoPuedeRecibir(receptor, destinos, await leerAlmacenPlantas());
  if (motivo) return error(motivo);

  let firma: Buffer;
  try {
    firma = cifrarFirma(pngDesdeDataUrl(String(formData.get("firma") ?? "")));
  } catch (e) {
    return error(`Falta la firma de quien recibe o no es válida. ${textoError(e)}`);
  }

  // En la compañía de pruebas, SAP pide la tasa del día para transferir (se copia de Firplak_SA).
  try {
    await tasaPruebas(db, compania, v.email);
  } catch (e) {
    return error(`No se pudo preparar la tasa de cambio en ${compania}. ${textoError(e)}`);
  }

  const { data: entrega, error: errorEntrega } = await db.from("picking_entregas").insert({
    lista_id: listaId, clave_idempotencia: clave, entrega_email: v.email, recibe_empleado_id: receptor.id, recibe_nombre: receptor.nombre,
    recibe_cargo: receptor.cargo, recibe_area: receptor.area, recibe_planta: receptor.planta, firma_cifrada: aBytea(firma), observaciones,
  }).select("id, creado_el").single();
  if (errorEntrega || !entrega) {
    console.error("No se pudo guardar la entrega", errorEntrega?.code, errorEntrega?.message);
    return error("No pudimos guardar la entrega. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.");
  }
  for (const l of lineas) await db.from("picking_lineas").update({ cantidad_entregada: entregada.get(l.id) ?? 0 }).eq("id", l.id);

  await crearTransferencias(db, entrega.id, listaId, compania, v.email, String(entrega.creado_el).slice(0, 10));
  olvidarSolicitudes();
  revalidatePath(RUTA_PICKING, "layout");
  redirect(`${RUTA_PICKING}/historial/${entrega.id}`);
}

// ===== Reintentar las transferencias que fallaron =====

export async function reintentarTransferencias(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.entregar");
  if ("estado" in v) return v;
  const entregaId = Number(formData.get("entrega"));
  if (!Number.isInteger(entregaId)) return error("No se identificó la entrega.");
  const db = createServiceClient();
  const { data: entrega } = await db.from("picking_entregas").select("id, lista_id, creado_el, picking_listas!inner(compania, estado)").eq("id", entregaId).maybeSingle();
  if (!entrega) return error("La entrega no existe.");
  const lista = entrega.picking_listas as unknown as { compania: string; estado: string };
  const compania = escrituraPermitida().compania;
  if (lista.compania !== compania) return error(`Esta entrega es de la compañía ${lista.compania}.`);
  if (lista.estado === "entregada") return { estado: "ok", mensaje: "Todas las transferencias ya están en SAP." };

  try {
    await tasaPruebas(db, compania, v.email);
  } catch (e) {
    return error(`No se pudo preparar la tasa de cambio en ${compania}. ${textoError(e)}`);
  }
  const r = await crearTransferencias(db, entregaId, entrega.lista_id, compania, v.email, String(entrega.creado_el).slice(0, 10));
  olvidarSolicitudes();
  revalidatePath(RUTA_PICKING, "layout");
  return r.fallas.length
    ? error(`Quedan transferencias sin crear. ${r.fallas.join(" · ")}`)
    : { estado: "ok", mensaje: `Transferencias creadas en SAP (${r.ok}). La entrega quedó completa.` };
}
