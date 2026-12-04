import "server-only";
import { leerTabla } from "@/lib/datos";
import { createClient } from "@/lib/supabase/server";
import { ESTADOS, type CorreoContactoEditado, type CorreoProveedorEditado, type Edicion, type EstadoManual, type EstadoVab } from "./types";

// Ediciones del VAB MP en Supabase (schema logistica, RLS solo @firplak.com). Son pocas filas y cambian con cada
// guardado, así que se leen en cada petición (sin caché).

export const TABLAS = {
  estadoManual: "vab_mp_estado_manual",
  correoProveedor: "vab_mp_correo_proveedor",
  correoContacto: "vab_mp_correo_contacto",
  ediciones: "vab_mp_ediciones",
} as const;

type FilaEstado = { doc_entry: number; line_num: number; estado: string; motivo: string; actualizado: string; actualizado_por: string };
type FilaCorreoProveedor = { codigo_proveedor: string; correo_principal: string | null; correos_contactos: string | null; actualizado: string; actualizado_por: string };
type FilaCorreoContacto = { codigo_contacto: number; codigo_proveedor: string; correo: string | null; actualizado: string; actualizado_por: string };
type FilaEdicion = { id: number; tabla: string; clave: string; referencia: string | null; campo: string; accion: Edicion["accion"]; valor_anterior: string | null; valor_nuevo: string | null; motivo: string | null; usuario: string; fecha: string };

const claveLinea = (docEntry: number, lineNum: number) => `${docEntry}-${lineNum}`;
export { claveLinea };

export async function leerEstadosManuales(): Promise<Map<string, EstadoManual>> {
  const filas = await leerTabla<FilaEstado>(TABLAS.estadoManual, "doc_entry, line_num, estado, motivo, actualizado, actualizado_por", "doc_entry");
  return new Map(
    filas
      .filter((f) => (ESTADOS as readonly string[]).includes(f.estado))
      .map((f) => [
        claveLinea(f.doc_entry, f.line_num),
        { docEntry: f.doc_entry, lineNum: f.line_num, estado: f.estado as EstadoVab, motivo: f.motivo, actualizado: f.actualizado, actualizadoPor: f.actualizado_por },
      ]),
  );
}

export async function leerCorreosProveedor(): Promise<Map<string, CorreoProveedorEditado>> {
  const filas = await leerTabla<FilaCorreoProveedor>(TABLAS.correoProveedor, "codigo_proveedor, correo_principal, correos_contactos, actualizado, actualizado_por", "codigo_proveedor");
  return new Map(filas.map((f) => [f.codigo_proveedor, { correoPrincipal: f.correo_principal, correosContactos: f.correos_contactos, actualizado: f.actualizado, actualizadoPor: f.actualizado_por }]));
}

export async function leerCorreosContacto(): Promise<Map<number, CorreoContactoEditado>> {
  const filas = await leerTabla<FilaCorreoContacto>(TABLAS.correoContacto, "codigo_contacto, codigo_proveedor, correo, actualizado, actualizado_por", "codigo_contacto");
  return new Map(filas.map((f) => [f.codigo_contacto, { codigoProveedor: f.codigo_proveedor, correo: f.correo, actualizado: f.actualizado, actualizadoPor: f.actualizado_por }]));
}

function aEdicion(f: FilaEdicion): Edicion {
  return { id: f.id, tabla: f.tabla, clave: f.clave, referencia: f.referencia, campo: f.campo, accion: f.accion, valorAnterior: f.valor_anterior, valorNuevo: f.valor_nuevo, motivo: f.motivo, usuario: f.usuario, fecha: f.fecha };
}

const COLUMNAS_EDICION = "id, tabla, clave, referencia, campo, accion, valor_anterior, valor_nuevo, motivo, usuario, fecha";

/** Historial de ediciones paginado (más reciente primero), con filtro opcional por tipo y texto. */
export async function leerEdiciones(opciones: { pagina: number; tamano: number; tabla?: string; buscar?: string }): Promise<{ filas: Edicion[]; total: number }> {
  const supabase = await createClient();
  let consulta = supabase.from(TABLAS.ediciones).select(COLUMNAS_EDICION, { count: "exact" }).order("fecha", { ascending: false }).order("id", { ascending: false });
  if (opciones.tabla) consulta = consulta.eq("tabla", opciones.tabla);
  if (opciones.buscar) {
    const texto = opciones.buscar.replace(/[%,()]/g, " ").trim();
    if (texto) consulta = consulta.or(`referencia.ilike.%${texto}%,usuario.ilike.%${texto}%,valor_nuevo.ilike.%${texto}%,valor_anterior.ilike.%${texto}%`);
  }
  const desde = (opciones.pagina - 1) * opciones.tamano;
  const { data, error, count } = await consulta.range(desde, desde + opciones.tamano - 1);
  if (error) throw new Error(`No se pudo leer el historial de ediciones: ${error.message}`);
  return { filas: ((data ?? []) as FilaEdicion[]).map(aEdicion), total: count ?? 0 };
}

/** Ediciones de un registro concreto (línea, proveedor o contacto). */
export async function leerEdicionesDe(tabla: string, clave: string): Promise<Edicion[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLAS.ediciones).select(COLUMNAS_EDICION).eq("tabla", tabla).eq("clave", clave).order("fecha", { ascending: false }).order("id", { ascending: false });
  if (error) throw new Error(`No se pudo leer el historial de ediciones: ${error.message}`);
  return ((data ?? []) as FilaEdicion[]).map(aEdicion);
}
