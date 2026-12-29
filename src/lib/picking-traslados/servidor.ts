import "server-only";
import { getSessionUser } from "@/lib/auth/session";
import { SIN_PERMISO_MENSAJE, tienePermiso } from "@/lib/auth/acceso";
import type { Db } from "@/lib/supabase/servicio";
import { ErrorSap } from "@/lib/sap/service-layer.ts";
import { ErrorValidacion, escrituraPermitida } from "@/lib/sap/escritura.ts";

// Apoyo de las acciones que escriben en SAP (sesión, permiso, candado e historial en sap_escrituras).
// Vive fuera de los archivos «use server» para que nada de esto quede expuesto como acción del navegador.

export type EstadoAccion = { estado: "inicial" | "error" | "ok"; mensaje: string };

const MODULO = "picking-traslados";
export const SESION_VENCIDA: EstadoAccion = { estado: "error", mensaje: "Tu sesión expiró. Vuelve a ingresar e intenta de nuevo." };
export const ERROR_BASE = "No pudimos guardar el picking. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_SOLICITUDES = 40;

export const error = (mensaje: string): EstadoAccion => ({ estado: "error", mensaje });

/** Rechazo seguro (SAP respondió con error o la validación previa lo impidió): no se creó nada en SAP.
 *  Si no, no sabemos (tiempo agotado o red) y la escritura queda pendiente de verificar. */
export const sapRespondio = (e: unknown) => (e instanceof ErrorSap && e.status > 0) || e instanceof ErrorValidacion;
export const textoError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1900);

export async function validar(permiso: string): Promise<{ email: string; nombre: string } | EstadoAccion> {
  const usuario = await getSessionUser();
  if (!usuario) return SESION_VENCIDA;
  if (!(await tienePermiso(permiso))) return error(SIN_PERMISO_MENSAJE);
  const candado = escrituraPermitida();
  if (!candado.permitida) return error(candado.motivo ?? "Las escrituras en SAP no están habilitadas.");
  return { email: usuario.email, nombre: usuario.name };
}

export async function registrarEscritura(db: Db, datos: { operacion: string; clave: string; compania: string; referencia: object; email: string }) {
  const { data: previa } = await db.from("sap_escrituras").select("id, intentos").eq("clave", datos.clave).maybeSingle();
  if (previa) {
    await db.from("sap_escrituras").update({ estado: "pendiente", error: null, intentos: previa.intentos + 1, solicitado_por: datos.email, terminado_el: null }).eq("id", previa.id);
    return previa.id as number;
  }
  const { data, error: e } = await db.from("sap_escrituras").insert({
    modulo: MODULO, operacion: datos.operacion, compania: datos.compania, clave: datos.clave, referencia: datos.referencia, solicitado_por: datos.email,
  }).select("id").single();
  if (e) throw new Error(`No se pudo registrar la escritura: ${e.message}`);
  return data.id as number;
}

export async function cerrarEscritura(db: Db, id: number, r: { ok: true; docEntry: number; docNum?: number | null } | { ok: false; error: string; pendiente?: boolean }) {
  await db.from("sap_escrituras").update(
    r.ok
      ? { estado: "ok", sap_doc_entry: r.docEntry, sap_doc_num: r.docNum ?? null, error: null, terminado_el: new Date().toISOString() }
      : { estado: r.pendiente ? "pendiente" : "error", error: r.error, terminado_el: r.pendiente ? null : new Date().toISOString() },
  ).eq("id", id);
}

