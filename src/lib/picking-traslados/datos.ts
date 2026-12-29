import "server-only";
import { leerTabla } from "@/lib/datos";
import { createClient } from "@/lib/supabase/server";
import type { ArticuloCatalogo, EstadoLista, Ubicacion } from "./types";

// Lecturas del módulo en Supabase (schema logistica) con la sesión del usuario: el RLS exige
// «picking-traslados.consultar». Las escrituras de listas, líneas y entregas las hace el servidor
// (acciones.ts) con la clave de servicio, después de validar el permiso.

export async function leerUbicaciones(): Promise<Map<string, Ubicacion>> {
  const filas = await leerTabla<Ubicacion>("picking_ubicaciones", "codigo, significado, alerta, orden", "orden");
  return new Map(filas.map((u) => [u.codigo, u]));
}

export async function leerCatalogo(): Promise<Map<string, ArticuloCatalogo>> {
  const filas = await leerTabla<{ item_code: string; pasillo: string | null; pesado: boolean }>("picking_articulos", "item_code, pasillo, pesado", "item_code");
  return new Map(filas.map((f) => [f.item_code, { itemCode: f.item_code, pasillo: f.pasillo, pesado: f.pesado }]));
}

export type ListaResumen = {
  id: number;
  compania: string;
  estado: EstadoLista;
  sapPicklist: number | null;
  creadoPor: string;
  creadoEl: string;
  separadoEl: string | null;
  lineas: number;
  solicitudes: number[];
  almacenes: string[];
};

type FilaLista = {
  id: number; compania: string; estado: EstadoLista; sap_picklist_entry: number | null; creado_por: string; creado_el: string;
  separado_el: string | null; picking_lineas: { solicitud_num: number; desde_almacen: string; hacia_almacen: string }[];
};

function aResumen(f: FilaLista): ListaResumen {
  return {
    id: f.id, compania: f.compania, estado: f.estado, sapPicklist: f.sap_picklist_entry, creadoPor: f.creado_por,
    creadoEl: f.creado_el, separadoEl: f.separado_el, lineas: f.picking_lineas.length,
    solicitudes: [...new Set(f.picking_lineas.map((l) => l.solicitud_num))].sort((a, b) => a - b),
    almacenes: [...new Set(f.picking_lineas.map((l) => `${l.desde_almacen} → ${l.hacia_almacen}`))].sort(),
  };
}

/** Pickings de la compañía actual; los activos primero. */
export async function listarPickings(compania: string, limite = 200): Promise<ListaResumen[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("picking_listas")
    .select("id, compania, estado, sap_picklist_entry, creado_por, creado_el, separado_el, picking_lineas(solicitud_num, desde_almacen, hacia_almacen)")
    .eq("compania", compania)
    .order("id", { ascending: false })
    .limit(limite);
  if (error) throw new Error(`No se pudieron leer los pickings: ${error.message}`);
  return ((data ?? []) as FilaLista[]).map(aResumen);
}

/** Líneas de solicitud (DocEntry-LineNum) que ya están en un picking activo de la app. */
export async function lineasEnPickingActivo(compania: string): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("picking_lineas")
    .select("solicitud_entry, solicitud_linea, lista_id, picking_listas!inner(estado, compania)")
    .in("picking_listas.estado", ["generada", "separada"])
    .eq("picking_listas.compania", compania)
    .limit(5000);
  if (error) throw new Error(`No se pudieron leer los pickings activos: ${error.message}`);
  return new Map((data ?? []).map((f: { solicitud_entry: number; solicitud_linea: number; lista_id: number }) => [`${f.solicitud_entry}-${f.solicitud_linea}`, f.lista_id]));
}

export type LineaGuardada = {
  id: number;
  solicitudEntry: number;
  solicitudNum: number;
  linea: number;
  itemCode: string;
  descripcion: string;
  desde: string;
  hacia: string;
  unidad: string;
  solicitada: number; // liberada en la lista de picking de SAP
  pendienteSap: number | null; // pendiente en la solicitud al generar (mayor que solicitada si no había stock)
  separada: number | null;
  entregada: number | null;
  pasillo: string | null;
  pesado: boolean;
  alerta: string | null;
  sapLinea: number | null;
};

export type EscrituraSap = {
  operacion: string; estado: "pendiente" | "ok" | "error"; sapDocEntry: number | null; sapDocNum: number | null;
  error: string | null; solicitadoPor: string; creadoEl: string; terminadoEl: string | null;
};

export type DetallePicking = ListaResumen & {
  observaciones: string | null;
  separadoPor: string | null;
  lineasDetalle: LineaGuardada[];
  escrituras: EscrituraSap[];
};

type FilaLinea = {
  id: number; solicitud_entry: number; solicitud_num: number; solicitud_linea: number; item_code: string; descripcion: string | null;
  desde_almacen: string; hacia_almacen: string; unidad: string | null; cantidad_solicitada: number; cantidad_pendiente: number | null; cantidad_separada: number | null;
  cantidad_entregada: number | null; pasillo: string | null; pesado: boolean; alerta: string | null; sap_linea: number | null;
};

export async function leerPicking(id: number): Promise<DetallePicking | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("picking_listas")
    .select("id, compania, estado, sap_picklist_entry, creado_por, creado_el, separado_por, separado_el, observaciones, picking_lineas(id, solicitud_entry, solicitud_num, solicitud_linea, item_code, descripcion, desde_almacen, hacia_almacen, unidad, cantidad_solicitada, cantidad_pendiente, cantidad_separada, cantidad_entregada, pasillo, pesado, alerta, sap_linea)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el picking: ${error.message}`);
  if (!data) return null;
  const f = data as Omit<FilaLista, "picking_lineas"> & { separado_por: string | null; observaciones: string | null; picking_lineas: FilaLinea[] };

  const { data: esc, error: errorEsc } = await supabase
    .from("sap_escrituras")
    .select("operacion, estado, sap_doc_entry, sap_doc_num, error, solicitado_por, creado_el, terminado_el")
    .eq("modulo", "picking-traslados")
    .contains("referencia", { lista: id })
    .order("id");
  if (errorEsc) throw new Error(`No se pudo leer el historial de SAP: ${errorEsc.message}`);

  return {
    ...aResumen(f),
    observaciones: f.observaciones,
    separadoPor: f.separado_por,
    lineasDetalle: f.picking_lineas
      .map((l) => ({
        id: l.id, solicitudEntry: l.solicitud_entry, solicitudNum: l.solicitud_num, linea: l.solicitud_linea, itemCode: l.item_code,
        descripcion: l.descripcion ?? "", desde: l.desde_almacen, hacia: l.hacia_almacen, unidad: l.unidad ?? "",
        solicitada: Number(l.cantidad_solicitada), pendienteSap: l.cantidad_pendiente === null ? null : Number(l.cantidad_pendiente), separada: l.cantidad_separada === null ? null : Number(l.cantidad_separada),
        entregada: l.cantidad_entregada === null ? null : Number(l.cantidad_entregada), pasillo: l.pasillo, pesado: l.pesado,
        alerta: l.alerta, sapLinea: l.sap_linea,
      }))
      .sort((a, b) => a.solicitudEntry - b.solicitudEntry || a.linea - b.linea),
    escrituras: ((esc ?? []) as { operacion: string; estado: EscrituraSap["estado"]; sap_doc_entry: number | null; sap_doc_num: number | null; error: string | null; solicitado_por: string; creado_el: string; terminado_el: string | null }[])
      .map((e) => ({ operacion: e.operacion, estado: e.estado, sapDocEntry: e.sap_doc_entry, sapDocNum: e.sap_doc_num, error: e.error, solicitadoPor: e.solicitado_por, creadoEl: e.creado_el, terminadoEl: e.terminado_el })),
  };
}

/** Almacén de destino → plantas cuyas personas pueden recibir (regla del desarrollador, 2026-12-16). */
export async function leerAlmacenPlantas(): Promise<Map<string, string[]>> {
  const filas = await leerTabla<{ almacen: string; planta: string }>("picking_almacen_plantas", "almacen, planta", "almacen");
  const m = new Map<string, string[]>();
  for (const f of filas) m.set(f.almacen, [...(m.get(f.almacen) ?? []), f.planta]);
  return m;
}

export async function leerPlantas(): Promise<{ planta: string; activos: number }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("picking_plantas");
  if (error) throw new Error(`No se pudieron leer las plantas: ${error.message}`);
  return ((data ?? []) as { planta: string; activos: number }[]).map((p) => ({ planta: p.planta, activos: Number(p.activos) }));
}

export type TransferenciaEntrega = { solicitud: number; estado: "pendiente" | "ok" | "error"; docNum: number | null; error: string | null };

export type EntregaResumen = {
  id: number;
  listaId: number;
  compania: string;
  creadoEl: string;
  entregaEmail: string;
  recibeNombre: string;
  recibeCargo: string | null;
  recibeArea: string | null;
  recibePlanta: string | null;
  observaciones: string | null;
  solicitudes: number[];
  almacenes: string[];
  articulos: number;
  transferencias: TransferenciaEntrega[];
};

type FilaEntrega = {
  id: number; lista_id: number; creado_el: string; entrega_email: string; recibe_nombre: string; recibe_cargo: string | null;
  recibe_area: string | null; recibe_planta: string | null; observaciones: string | null;
  picking_listas: { compania: string; picking_lineas: { solicitud_num: number; desde_almacen: string; hacia_almacen: string; item_code: string; cantidad_entregada: number | null }[] };
};

type FilaEscrituraEntrega = { estado: TransferenciaEntrega["estado"]; sap_doc_num: number | null; error: string | null; referencia: { entrega?: number; solicitud_num?: number } };

function aEntrega(f: FilaEntrega, escrituras: FilaEscrituraEntrega[]): EntregaResumen {
  const lineas = f.picking_listas.picking_lineas.filter((l) => Number(l.cantidad_entregada ?? 0) > 0);
  return {
    id: f.id, listaId: f.lista_id, compania: f.picking_listas.compania, creadoEl: f.creado_el, entregaEmail: f.entrega_email,
    recibeNombre: f.recibe_nombre, recibeCargo: f.recibe_cargo, recibeArea: f.recibe_area, recibePlanta: f.recibe_planta, observaciones: f.observaciones,
    solicitudes: [...new Set(lineas.map((l) => l.solicitud_num))].sort((a, b) => a - b),
    almacenes: [...new Set(lineas.map((l) => `${l.desde_almacen} → ${l.hacia_almacen}`))].sort(),
    articulos: new Set(lineas.map((l) => l.item_code)).size,
    transferencias: escrituras.filter((e) => e.referencia?.entrega === f.id)
      .map((e) => ({ solicitud: Number(e.referencia.solicitud_num), estado: e.estado, docNum: e.sap_doc_num, error: e.error }))
      .sort((a, b) => a.solicitud - b.solicitud),
  };
}

const COLUMNAS_ENTREGA = "id, lista_id, creado_el, entrega_email, recibe_nombre, recibe_cargo, recibe_area, recibe_planta, observaciones, picking_listas!inner(compania, picking_lineas(solicitud_num, desde_almacen, hacia_almacen, item_code, cantidad_entregada))";

async function escriturasDeEntregas(ids: number[]): Promise<FilaEscrituraEntrega[]> {
  if (!ids.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("sap_escrituras").select("estado, sap_doc_num, error, referencia")
    .eq("modulo", "picking-traslados").eq("operacion", "transferencia.crear")
    .in("referencia->>entrega", ids.map(String));
  if (error) throw new Error(`No se pudieron leer las transferencias: ${error.message}`);
  return (data ?? []) as FilaEscrituraEntrega[];
}

/** Historial de entregas de la compañía actual, las más recientes primero. */
export async function listarEntregas(compania: string, limite = 300): Promise<EntregaResumen[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("picking_entregas").select(COLUMNAS_ENTREGA)
    .eq("picking_listas.compania", compania).order("id", { ascending: false }).limit(limite);
  if (error) throw new Error(`No se pudieron leer las entregas: ${error.message}`);
  const filas = (data ?? []) as unknown as FilaEntrega[];
  const escrituras = await escriturasDeEntregas(filas.map((f) => f.id));
  return filas.map((f) => aEntrega(f, escrituras));
}

export type DetalleEntrega = EntregaResumen & { firmaCifrada: string; lineas: LineaGuardada[] };

export async function leerEntrega(id: number): Promise<DetalleEntrega | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("picking_entregas").select(`${COLUMNAS_ENTREGA}, firma_cifrada`).eq("id", id).maybeSingle();
  if (error) throw new Error(`No se pudo leer la entrega: ${error.message}`);
  if (!data) return null;
  const f = data as unknown as FilaEntrega & { firma_cifrada: string };
  const [escrituras, picking] = await Promise.all([escriturasDeEntregas([id]), leerPicking(f.lista_id)]);
  return { ...aEntrega(f, escrituras), firmaCifrada: f.firma_cifrada, lineas: picking?.lineasDetalle ?? [] };
}

/** Id de la entrega de un picking (hay una por picking), o null. */
export async function entregaDePicking(listaId: number): Promise<number | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("picking_entregas").select("id").eq("lista_id", listaId).maybeSingle();
  return (data?.id as number | undefined) ?? null;
}

export type CambioCatalogo = { id: number; itemCode: string; accion: "crear" | "editar" | "eliminar"; antes: Record<string, unknown> | null; despues: Record<string, unknown> | null; hechoPor: string; hechoEl: string };

/** Últimos cambios del catálogo hechos desde la app (la carga inicial quedó como «sql»). */
export async function ultimosCambiosCatalogo(limite = 30): Promise<CambioCatalogo[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("picking_articulos_cambios").select("id, item_code, accion, antes, despues, hecho_por, hecho_el")
    .neq("hecho_por", "sql").order("id", { ascending: false }).limit(limite);
  if (error) throw new Error(`No se pudo leer el historial del catálogo: ${error.message}`);
  return ((data ?? []) as { id: number; item_code: string; accion: CambioCatalogo["accion"]; antes: CambioCatalogo["antes"]; despues: CambioCatalogo["despues"]; hecho_por: string; hecho_el: string }[])
    .map((c) => ({ id: c.id, itemCode: c.item_code, accion: c.accion, antes: c.antes, despues: c.despues, hechoPor: c.hecho_por, hechoEl: c.hecho_el }));
}

export async function leerCatalogoCompleto(): Promise<{ itemCode: string; descripcion: string | null; pasillo: string | null; pesado: boolean; actualizadoPor: string; actualizadoEl: string }[]> {
  const filas = await leerTabla<{ item_code: string; descripcion: string | null; pasillo: string | null; pesado: boolean; actualizado_por: string; actualizado_el: string }>(
    "picking_articulos", "item_code, descripcion, pasillo, pesado, actualizado_por, actualizado_el", "item_code");
  return filas.map((f) => ({ itemCode: f.item_code, descripcion: f.descripcion, pasillo: f.pasillo, pesado: f.pesado, actualizadoPor: f.actualizado_por, actualizadoEl: f.actualizado_el }));
}
