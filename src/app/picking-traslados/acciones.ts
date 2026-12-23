"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServiceClient, type Db } from "@/lib/supabase/servicio";
import { crearListaPicking, efectuarPicking, escrituraPermitida, leerListaPicking, leerSolicitud, type ListaPickingSap } from "@/lib/sap/escritura.ts";
import { cerrarEscritura, ERROR_BASE, error, MAX_SOLICITUDES, registrarEscritura, sapRespondio, textoError, UUID, validar, type EstadoAccion } from "@/lib/picking-traslados/servidor";
import { aLineasPicking, redondear, repartirSeparado } from "@/lib/picking-traslados/consolidar";
import { leerCatalogo, leerUbicaciones } from "@/lib/picking-traslados/datos";
import { buscarListaPorMarca, olvidarSolicitudes, stockEnAlmacenes } from "@/lib/picking-traslados/sap";
import { marcaListaSap, RUTA_PICKING, type LineaSolicitud } from "@/lib/picking-traslados/types";

// Acciones de Picking y Traslados que escriben en SAP (skill sap-service-layer-escritura).
// Orden en cada una: sesión → permiso → candado de escritura → datos frescos de SAP → registro «pendiente»
// en Supabase → escritura en SAP → resultado. Si SAP no responde, la escritura queda pendiente y se verifica
// en SAP antes de repetirla, para no duplicar documentos.

export type { EstadoAccion } from "@/lib/picking-traslados/servidor";

/** Guarda en cada línea de la app el LineNumber de la lista de SAP (por solicitud y línea). */
async function enlazarLista(db: Db, listaId: number, sap: ListaPickingSap) {
  const { data: lineas } = await db.from("picking_lineas").select("id, solicitud_entry, solicitud_linea").eq("lista_id", listaId);
  for (const l of (lineas ?? []) as { id: number; solicitud_entry: number; solicitud_linea: number }[]) {
    const s = sap.PickListsLines.find((x) => x.OrderEntry === l.solicitud_entry && x.OrderRowID === l.solicitud_linea);
    if (s) await db.from("picking_lineas").update({ sap_linea: s.LineNumber }).eq("id", l.id);
  }
  await db.from("picking_listas").update({ sap_picklist_entry: sap.Absoluteentry }).eq("id", listaId);
}

// ===== Generar el picking (crea la lista de picking en SAP) =====

export async function generarPicking(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.separar");
  if ("estado" in v) return v;
  const clave = String(formData.get("clave") ?? "");
  if (!UUID.test(clave)) return error("No se pudo identificar la solicitud de picking. Recarga la página.");
  const entries = [...new Set(formData.getAll("sol").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!entries.length) return error("Elige al menos una solicitud de traslado.");
  if (entries.length > MAX_SOLICITUDES) return error(`Elige máximo ${MAX_SOLICITUDES} solicitudes por picking.`);

  const db = createServiceClient();
  const compania = escrituraPermitida().compania;

  // Idempotencia: si este mismo envío ya creó el picking (doble clic o reintento), se va a él.
  const { data: existente } = await db.from("picking_listas").select("id").eq("clave_idempotencia", clave).maybeSingle();
  if (existente) redirect(`${RUTA_PICKING}/picking/${existente.id}`);

  // Datos frescos de SAP (sin caché) y líneas que ya estén en otro picking activo de la app.
  let lineas: LineaSolicitud[] = [];
  try {
    for (const entry of entries) {
      const s = await leerSolicitud(entry);
      if (s.DocumentStatus !== "bost_Open") continue;
      for (const l of s.StockTransferLines) {
        if (l.LineStatus !== "bost_Open" || l.RemainingOpenQuantity <= 0) continue;
        lineas.push({
          solicitudEntry: s.DocEntry, solicitudNum: s.DocNum, linea: l.LineNum, itemCode: l.ItemCode, descripcion: l.ItemDescription ?? "",
          cantidad: l.Quantity, pendiente: l.RemainingOpenQuantity, desde: l.FromWarehouseCode, hacia: l.WarehouseCode, unidad: l.MeasureUnit ?? "",
        });
      }
    }
  } catch (e) {
    return error(`No se pudieron leer las solicitudes en SAP. ${textoError(e)}`);
  }
  const { data: activas, error: errorActivas } = await db
    .from("picking_lineas").select("solicitud_entry, solicitud_linea, picking_listas!inner(estado, compania)")
    .in("solicitud_entry", entries).in("picking_listas.estado", ["generada", "separada"]).eq("picking_listas.compania", compania);
  if (errorActivas) return error(ERROR_BASE);
  const ocupadas = new Set((activas ?? []).map((a: { solicitud_entry: number; solicitud_linea: number }) => `${a.solicitud_entry}-${a.solicitud_linea}`));
  lineas = lineas.filter((l) => !ocupadas.has(`${l.solicitudEntry}-${l.linea}`));
  if (!lineas.length) return error("Las solicitudes elegidas ya no tienen líneas abiertas sin picking. Recarga la lista de solicitudes.");

  // Stock en el almacén de origen: SAP rechaza la lista entera si un artículo no alcanza.
  let faltan: { itemCode: string; almacen: string; cantidad: number; unidad: string; solicitudes: Set<number>; hay: number }[];
  try {
    const stock = await stockEnAlmacenes(lineas.map((l) => l.itemCode));
    const pedido = new Map<string, { itemCode: string; almacen: string; cantidad: number; unidad: string; solicitudes: Set<number> }>();
    for (const l of lineas) {
      const k = `${l.itemCode}|${l.desde}`;
      const p = pedido.get(k) ?? { itemCode: l.itemCode, almacen: l.desde, cantidad: 0, unidad: l.unidad, solicitudes: new Set<number>() };
      p.cantidad = redondear(p.cantidad + l.pendiente);
      p.solicitudes.add(l.solicitudNum);
      pedido.set(k, p);
    }
    faltan = [...pedido.entries()].filter(([k, p]) => (stock.get(k) ?? 0) < p.cantidad).map(([k, p]) => ({ ...p, hay: stock.get(k) ?? 0 }));
  } catch (e) {
    return error(`No se pudo revisar el stock en SAP. ${textoError(e)}`);
  }
  if (faltan.length) {
    const fmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });
    const detalle = faltan.slice(0, 8)
      .map((f) => `${f.itemCode} en ${f.almacen}: se piden ${fmt.format(f.cantidad)}${f.unidad ? ` ${f.unidad}` : ""} y hay ${fmt.format(f.hay)} (solicitud ${[...f.solicitudes].join(", ")})`)
      .join("; ");
    const cuantos = faltan.length === 1 ? "1 artículo" : `${faltan.length} artículos`;
    const resto = faltan.length > 8 ? `; y ${faltan.length - 8} más` : "";
    return error(`No hay stock suficiente en el almacén de origen para ${cuantos}, y SAP no deja liberar el picking así: ${detalle}${resto}. No se creó nada en SAP.`);
  }

  const [catalogo, ubicaciones] = await Promise.all([leerCatalogo(), leerUbicaciones()]);
  const conCatalogo = aLineasPicking(lineas, catalogo, ubicaciones);

  const { data: lista, error: errorLista } = await db.from("picking_listas")
    .insert({ compania, clave_idempotencia: clave, creado_por: v.email }).select("id").single();
  if (errorLista || !lista) {
    console.error("No se pudo crear el picking", errorLista?.code, errorLista?.message);
    return error(ERROR_BASE);
  }
  const listaId = lista.id as number;
  const { error: errorLineas } = await db.from("picking_lineas").insert(conCatalogo.map((l) => ({
    lista_id: listaId, solicitud_entry: l.solicitudEntry, solicitud_num: l.solicitudNum, solicitud_linea: l.linea, item_code: l.itemCode,
    descripcion: l.descripcion, desde_almacen: l.desde, hacia_almacen: l.hacia, unidad: l.unidad, cantidad_solicitada: l.pendiente,
    pasillo: l.pasillo, pesado: l.pesado, alerta: l.alerta,
  })));
  if (errorLineas) {
    console.error("No se pudieron guardar las líneas del picking", errorLineas.code, errorLineas.message);
    await db.from("picking_listas").delete().eq("id", listaId);
    return error(ERROR_BASE);
  }

  const escrituraId = await registrarEscritura(db, { operacion: "picklist.crear", clave: `picklist.crear:lista:${listaId}`, compania, referencia: { lista: listaId, solicitudes: entries }, email: v.email });
  try {
    const sap = await crearListaPicking({
      recoge: v.nombre,
      observacion: marcaListaSap(listaId),
      lineas: conCatalogo.map((l) => ({ solicitudEntry: l.solicitudEntry, linea: l.linea, cantidad: l.pendiente })),
    });
    await enlazarLista(db, listaId, sap);
    await cerrarEscritura(db, escrituraId, { ok: true, docEntry: sap.Absoluteentry });
  } catch (e) {
    if (sapRespondio(e)) {
      // SAP (o la validación previa) rechazó: no se creó nada en SAP. Se quita el picking de la app.
      await cerrarEscritura(db, escrituraId, { ok: false, error: textoError(e) });
      await db.from("picking_listas").delete().eq("id", listaId);
      return error(`SAP no creó la lista de picking. ${textoError(e)}`);
    }
    // No sabemos si SAP la creó (tiempo agotado o red): queda pendiente para verificar.
    await cerrarEscritura(db, escrituraId, { ok: false, error: textoError(e), pendiente: true });
  }
  olvidarSolicitudes();
  revalidatePath(RUTA_PICKING, "layout");
  redirect(`${RUTA_PICKING}/picking/${listaId}`);
}

// ===== Verificar y reintentar la lista en SAP (cuando una respuesta se perdió) =====

export async function verificarListaSap(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.separar");
  if ("estado" in v) return v;
  const listaId = Number(formData.get("lista"));
  if (!Number.isInteger(listaId)) return error("No se identificó el picking.");
  const db = createServiceClient();
  const { data: lista } = await db.from("picking_listas").select("id, estado, compania, sap_picklist_entry, creado_el").eq("id", listaId).maybeSingle();
  if (!lista) return error("El picking no existe.");
  if (lista.sap_picklist_entry) return { estado: "ok", mensaje: `El picking ya está enlazado con la lista ${lista.sap_picklist_entry} de SAP.` };
  if (lista.estado !== "generada") return error("Este picking ya no se puede enviar a SAP.");
  if (lista.compania !== escrituraPermitida().compania) return error(`Este picking es de la compañía ${lista.compania}.`);

  const escrituraId = await registrarEscritura(db, { operacion: "picklist.crear", clave: `picklist.crear:lista:${listaId}`, compania: lista.compania, referencia: { lista: listaId }, email: v.email });
  try {
    const encontrada = await buscarListaPorMarca(marcaListaSap(listaId), String(lista.creado_el).slice(0, 10));
    let sap: ListaPickingSap;
    if (encontrada) {
      sap = await leerListaPicking(encontrada);
    } else {
      const { data: lineas } = await db.from("picking_lineas").select("solicitud_entry, solicitud_linea, cantidad_solicitada").eq("lista_id", listaId);
      sap = await crearListaPicking({
        recoge: v.nombre,
        observacion: marcaListaSap(listaId),
        lineas: ((lineas ?? []) as { solicitud_entry: number; solicitud_linea: number; cantidad_solicitada: number }[])
          .map((l) => ({ solicitudEntry: l.solicitud_entry, linea: l.solicitud_linea, cantidad: Number(l.cantidad_solicitada) })),
      });
    }
    await enlazarLista(db, listaId, sap);
    await cerrarEscritura(db, escrituraId, { ok: true, docEntry: sap.Absoluteentry });
    revalidatePath(RUTA_PICKING, "layout");
    return { estado: "ok", mensaje: encontrada ? `La lista ya existía en SAP (${sap.Absoluteentry}); quedó enlazada.` : `Lista de picking ${sap.Absoluteentry} creada en SAP.` };
  } catch (e) {
    await cerrarEscritura(db, escrituraId, { ok: false, error: textoError(e), pendiente: !sapRespondio(e) });
    revalidatePath(RUTA_PICKING, "layout");
    return error(`No se pudo completar en SAP. ${textoError(e)}`);
  }
}

// ===== Confirmar lo separado (efectúa el picking en SAP) =====

export async function confirmarSeparado(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.separar");
  if ("estado" in v) return v;
  const listaId = Number(formData.get("lista"));
  if (!Number.isInteger(listaId)) return error("No se identificó el picking.");
  const db = createServiceClient();
  const { data: lista } = await db.from("picking_listas").select("id, estado, compania, sap_picklist_entry").eq("id", listaId).maybeSingle();
  if (!lista) return error("El picking no existe.");
  if (lista.estado !== "generada") return error("Este picking ya fue confirmado.");
  if (!lista.sap_picklist_entry) return error("El picking todavía no tiene lista en SAP. Usa «Verificar en SAP» primero.");
  if (lista.compania !== escrituraPermitida().compania) return error(`Este picking es de la compañía ${lista.compania}.`);

  const { data: filas } = await db.from("picking_lineas")
    .select("id, solicitud_entry, solicitud_linea, item_code, unidad, cantidad_solicitada, sap_linea").eq("lista_id", listaId)
    .order("solicitud_entry").order("solicitud_linea");
  const lineas = ((filas ?? []) as { id: number; item_code: string; unidad: string | null; cantidad_solicitada: number; sap_linea: number | null }[])
    .map((l) => ({ ...l, cantidad_solicitada: Number(l.cantidad_solicitada) }));
  if (lineas.some((l) => l.sap_linea === null)) return error("Hay líneas sin enlace a la lista de SAP. Usa «Verificar en SAP».");

  // Cantidad separada por artículo (como la hoja PICKING) y reparto entre sus líneas de solicitud.
  const porArticulo = new Map<string, typeof lineas>();
  for (const l of lineas) {
    const k = `${l.item_code}|${l.unidad ?? ""}`;
    porArticulo.set(k, [...(porArticulo.get(k) ?? []), l]);
  }
  const separadoPorLinea = new Map<number, number>();
  for (const [k, ls] of porArticulo) {
    const texto = String(formData.get(`q:${k}`) ?? "").replace(",", ".").trim();
    const q = Number(texto);
    const total = redondear(ls.reduce((s, l) => s + l.cantidad_solicitada, 0));
    const codigo = k.split("|")[0];
    if (texto === "" || !Number.isFinite(q) || q < 0) return error(`Escribe la cantidad separada de ${codigo} (0 si no se encontró).`);
    if (q > total + 1e-6) return error(`La cantidad separada de ${codigo} (${q}) supera lo solicitado (${total}).`);
    for (const [id, c] of repartirSeparado(ls.map((l) => ({ id: l.id, pendiente: l.cantidad_solicitada })), q)) separadoPorLinea.set(id, c);
  }
  if ([...separadoPorLinea.values()].every((c) => c === 0)) return error("No hay nada separado. Si no se encontró ningún artículo, no confirmes el picking.");

  const escrituraId = await registrarEscritura(db, { operacion: "picklist.efectuar", clave: `picklist.efectuar:lista:${listaId}`, compania: lista.compania, referencia: { lista: listaId, sap_lista: lista.sap_picklist_entry }, email: v.email });
  try {
    await efectuarPicking(lista.sap_picklist_entry, lineas.map((l) => ({ lineNumber: l.sap_linea!, cantidad: separadoPorLinea.get(l.id) ?? 0 })));
    for (const l of lineas) await db.from("picking_lineas").update({ cantidad_separada: separadoPorLinea.get(l.id) ?? 0 }).eq("id", l.id);
    await db.from("picking_listas").update({ estado: "separada", separado_por: v.email, separado_el: new Date().toISOString() }).eq("id", listaId);
    await cerrarEscritura(db, escrituraId, { ok: true, docEntry: lista.sap_picklist_entry });
  } catch (e) {
    // Efectuar es idempotente (fija cantidades), así que se puede repetir sin riesgo de duplicar.
    await cerrarEscritura(db, escrituraId, { ok: false, error: textoError(e), pendiente: !sapRespondio(e) });
    revalidatePath(RUTA_PICKING, "layout");
    return error(`SAP no registró el picking. ${textoError(e)} Puedes intentarlo de nuevo.`);
  }
  revalidatePath(RUTA_PICKING, "layout");
  return { estado: "ok", mensaje: `Picking confirmado y efectuado en SAP (lista ${lista.sap_picklist_entry}). Sigue la entrega con firma.` };
}


// ===== Anular un picking (solo en la app) =====
// Libera las líneas de las solicitudes para otro picking. No toca SAP: cerrar la lista de picking en SAP
// sería otra escritura no aprobada; si la lista existe en SAP, se cierra a mano allá (el mensaje lo indica).

export async function anularPicking(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const v = await validar("picking-traslados.separar");
  if ("estado" in v) return v;
  const listaId = Number(formData.get("lista"));
  const motivo = String(formData.get("motivo") ?? "").replace(/\s+/g, " ").trim();
  if (!Number.isInteger(listaId)) return error("No se identificó el picking.");
  if (motivo.length < 3) return error("Escribe el motivo de la anulación (mínimo 3 caracteres).");
  if (motivo.length > 500) return error("El motivo admite máximo 500 caracteres.");
  const db = createServiceClient();
  const { data: lista } = await db.from("picking_listas").select("id, estado, sap_picklist_entry").eq("id", listaId).maybeSingle();
  if (!lista) return error("El picking no existe.");
  if (lista.estado === "entregada" || lista.estado === "anulada") return error("Este picking ya no se puede anular.");
  const { data: entrega } = await db.from("picking_entregas").select("id").eq("lista_id", listaId).maybeSingle();
  if (entrega) return error("Este picking ya tiene una entrega firmada; no se puede anular.");
  const { error: e } = await db.from("picking_listas").update({ estado: "anulada", anulado_por: v.email, anulado_el: new Date().toISOString(), motivo_anulacion: motivo }).eq("id", listaId);
  if (e) return error(ERROR_BASE);
  olvidarSolicitudes();
  revalidatePath(RUTA_PICKING, "layout");
  return {
    estado: "ok",
    mensaje: lista.sap_picklist_entry
      ? `Picking anulado en la app. La lista ${lista.sap_picklist_entry} sigue abierta en SAP: ciérrala allá para liberar lo reservado.`
      : "Picking anulado.",
  };
}
