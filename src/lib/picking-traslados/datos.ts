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
  solicitada: number;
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
  desde_almacen: string; hacia_almacen: string; unidad: string | null; cantidad_solicitada: number; cantidad_separada: number | null;
  cantidad_entregada: number | null; pasillo: string | null; pesado: boolean; alerta: string | null; sap_linea: number | null;
};

export async function leerPicking(id: number): Promise<DetallePicking | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("picking_listas")
    .select("id, compania, estado, sap_picklist_entry, creado_por, creado_el, separado_por, separado_el, observaciones, picking_lineas(id, solicitud_entry, solicitud_num, solicitud_linea, item_code, descripcion, desde_almacen, hacia_almacen, unidad, cantidad_solicitada, cantidad_separada, cantidad_entregada, pasillo, pesado, alerta, sap_linea)")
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
        solicitada: Number(l.cantidad_solicitada), separada: l.cantidad_separada === null ? null : Number(l.cantidad_separada),
        entregada: l.cantidad_entregada === null ? null : Number(l.cantidad_entregada), pasillo: l.pasillo, pesado: l.pesado,
        alerta: l.alerta, sapLinea: l.sap_linea,
      }))
      .sort((a, b) => a.solicitudEntry - b.solicitudEntry || a.linea - b.linea),
    escrituras: ((esc ?? []) as { operacion: string; estado: EscrituraSap["estado"]; sap_doc_entry: number | null; sap_doc_num: number | null; error: string | null; solicitado_por: string; creado_el: string; terminado_el: string | null }[])
      .map((e) => ({ operacion: e.operacion, estado: e.estado, sapDocEntry: e.sap_doc_entry, sapDocNum: e.sap_doc_num, error: e.error, solicitadoPor: e.solicitado_por, creadoEl: e.creado_el, terminadoEl: e.terminado_el })),
  };
}
