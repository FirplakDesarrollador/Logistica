import "server-only";
import type { Db } from "@/lib/supabase/servicio";
import { COLUMNAS_LINEA, COLUMNAS_SOLICITUD, type ConfigEntregas, type LineaSolicitud, type ProveedorEntregas, type Solicitud } from "./types";

// Lecturas comunes. Reciben el cliente: con la sesión del usuario (RLS por permisos) en las pantallas,
// o con la clave de servicio en el motor y en la página del proveedor.

const COLUMNAS_CONFIG =
  "correo_remitente, cuenta_organizadora, correo_almacen_mp, correos_compras, hora_ejecucion, zona_horaria, tipo_dias, vigencia_enlace_dias, recordatorio_horas, max_recordatorios, avisar_compras_sin_respuesta, usar_fecha_estimada, duracion_evento_min, hora_evento_defecto, correos_activos, eventos_activos, teams_activo, modo_pruebas, correos_prueba, asunto_plantilla, actualizado_por, actualizado_el";

export async function leerConfig(db: Db): Promise<ConfigEntregas> {
  const { data, error } = await db.from("entregas_config").select(COLUMNAS_CONFIG).eq("id", 1).single();
  if (error || !data) throw new Error(`No se pudo leer la configuración de entregas: ${error?.message ?? "sin fila"}`);
  const c = data as ConfigEntregas;
  return { ...c, hora_ejecucion: c.hora_ejecucion.slice(0, 5), hora_evento_defecto: c.hora_evento_defecto?.slice(0, 5) ?? null };
}

export async function leerProveedores(db: Db): Promise<ProveedorEntregas[]> {
  const { data, error } = await db.from("entregas_proveedores")
    .select("id, codigo_proveedor, nombre, lead_time_dias, aviso_dias, notificaciones_activas, origen, observacion, actualizado_por, actualizado_el")
    .order("nombre");
  if (error) throw new Error(`No se pudieron leer los proveedores: ${error.message}`);
  return (data ?? []) as ProveedorEntregas[];
}

/** Todas las solicitudes (en páginas de 1.000) con un filtro opcional de estados. */
export async function leerSolicitudes(db: Db, estados?: readonly string[]): Promise<Solicitud[]> {
  const filas: Solicitud[] = [];
  for (let desde = 0; ; desde += 1000) {
    let q = db.from("entregas_solicitudes").select(COLUMNAS_SOLICITUD).order("fecha_entrega", { ascending: false }).range(desde, desde + 999);
    if (estados) q = q.in("estado", estados as string[]);
    const { data, error } = await q;
    if (error) throw new Error(`No se pudieron leer las solicitudes: ${error.message}`);
    filas.push(...((data ?? []) as Solicitud[]));
    if (!data || data.length < 1000) break;
  }
  return filas.map(normalizarSolicitud);
}

export function normalizarSolicitud(s: Solicitud): Solicitud {
  return { ...s, hora_estimada: s.hora_estimada?.slice(0, 5) ?? null };
}

/** Líneas de las solicitudes indicadas (en bloques para no exceder la URL). */
export async function leerLineas(db: Db, ids: string[]): Promise<Map<string, LineaSolicitud[]>> {
  const mapa = new Map<string, LineaSolicitud[]>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db.from("entregas_solicitud_lineas").select(COLUMNAS_LINEA).in("solicitud_id", ids.slice(i, i + 150)).order("numero_oc").order("numero_linea");
    if (error) throw new Error(`No se pudieron leer las líneas: ${error.message}`);
    for (const l of (data ?? []) as LineaSolicitud[]) {
      const lista = mapa.get(l.solicitud_id) ?? [];
      lista.push({ ...l, cantidad: Number(l.cantidad), recibido: Number(l.recibido), pendiente: Number(l.pendiente) });
      mapa.set(l.solicitud_id, lista);
    }
  }
  return mapa;
}

/** Correo principal de cada proveedor: el editado en la app (VAB MP › Proveedores) o el de SAP. */
export async function leerCorreosEditados(db: Db): Promise<Map<string, string | null>> {
  const { data, error } = await db.from("vab_mp_correo_proveedor").select("codigo_proveedor, correo_principal");
  if (error) throw new Error(`No se pudieron leer los correos editados: ${error.message}`);
  return new Map((data ?? []).map((f) => [f.codigo_proveedor as string, (f.correo_principal as string | null) ?? null]));
}

export function separarCorreos(texto: string | null | undefined): string[] {
  return [...new Set((texto ?? "").split(/[;,\s]+/).map((c) => c.trim().toLowerCase()).filter((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)))];
}
