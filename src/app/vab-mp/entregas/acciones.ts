"use server";

import { revalidatePath } from "next/cache";
import { SIN_PERMISO_MENSAJE, tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { hoyColombia } from "@/lib/consulta";
import { leerConfig, leerLineas, normalizarSolicitud } from "@/lib/entregas/datos";
import { ejecutarMotor, reenviarGrupos } from "@/lib/entregas/motor";
import { trasDecision } from "@/lib/entregas/seguimiento";
import { COLUMNAS_SOLICITUD, RUTA_ENTREGAS, type Solicitud } from "@/lib/entregas/types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/servicio";

// Acciones del panel de entregas. Cada una valida el permiso aquí y la base lo vuelve a validar (RLS o
// funciones con tiene_permiso). Los cambios de configuración y tiempos quedan en entregas_historial por trigger.

export type EstadoAccion = { estado: "inicial" | "error" | "ok"; mensaje: string };

const SESION_VENCIDA: EstadoAccion = { estado: "error", mensaje: "Tu sesión expiró. Vuelve a ingresar para guardar el cambio." };
const ERROR_GUARDAR = "No pudimos guardar el cambio. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.";
const CORREO = /^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$/;
const CORREO_FIRPLAK = /^[^@\s;,]+@firplak\.com$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const texto = (v: FormDataEntryValue | null, max = 1000) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const entero = (v: FormDataEntryValue | null, min: number, max: number) => {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const listaCorreos = (v: FormDataEntryValue | null) => [...new Set(String(v ?? "").split(/[;,\s]+/).map((c) => c.trim().toLowerCase()).filter(Boolean))];

async function exigir(permiso: string): Promise<EstadoAccion | null> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso(permiso))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  return null;
}

/** Compras aprueba o rechaza la nueva fecha propuesta por el proveedor (SAP no se modifica). */
export async function decidirReprogramacion(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const bloqueo = await exigir("entregas.aprobar");
  if (bloqueo) return bloqueo;
  const id = String(formData.get("id") ?? "");
  const aprobar = formData.get("decision") === "aprobar";
  const comentario = texto(formData.get("comentario"));
  if (!UUID.test(id)) return { estado: "error", mensaje: "No se identificó la solicitud." };
  if (!aprobar && comentario.length < 3) return { estado: "error", mensaje: "Escribe por qué se rechaza la reprogramación." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("entregas_decidir_reprogramacion", { p_solicitud: id, p_aprobar: aprobar, p_comentario: comentario || null });
  if (error) {
    console.error("No se pudo decidir la reprogramación", id, error.code, error.message);
    return { estado: "error", mensaje: error.code === "P0001" || error.code === "42501" ? error.message : ERROR_GUARDAR };
  }
  try {
    await trasDecision(createServiceClient(), id);
  } catch (e) {
    console.error("Decisión guardada, pero falló un aviso", id, e instanceof Error ? e.message : e);
  }
  revalidatePath(RUTA_ENTREGAS, "layout");
  return { estado: "ok", mensaje: aprobar ? "Reprogramación aprobada. Se avisó a Almacén MP y se actualizó el evento." : "Reprogramación rechazada. Se avisó a Almacén MP." };
}

/** Reenvía la solicitud al proveedor con un enlace nuevo (el anterior deja de servir). */
export async function reenviarSolicitud(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const bloqueo = await exigir("entregas.aprobar");
  if (bloqueo) return bloqueo;
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { estado: "error", mensaje: "No se identificó la solicitud." };

  const db = createServiceClient();
  const config = await leerConfig(db);
  if (!config.correos_activos) return { estado: "error", mensaje: "Los correos están apagados en la configuración." };
  const { data, error } = await db.from("entregas_solicitudes").select(COLUMNAS_SOLICITUD).eq("id", id).single();
  if (error || !data) return { estado: "error", mensaje: "La solicitud no existe." };
  const s = normalizarSolicitud(data as Solicitud);
  if (!["notificacion_enviada", "error_notificacion", "pendiente_notificacion", "sin_confirmacion"].includes(s.estado)) {
    return { estado: "error", mensaje: "Solo se reenvían solicitudes sin respuesta del proveedor." };
  }
  if (s.fecha_entrega <= hoyColombia()) return { estado: "error", mensaje: "La fecha de entrega ya llegó: no tiene sentido pedir confirmación." };

  const actor = (await getSessionUser())?.email ?? "panel";
  if (s.estado === "sin_confirmacion") {
    await db.from("entregas_solicitudes").update({ estado: "notificacion_enviada" }).eq("id", id).eq("estado", "sin_confirmacion");
    s.estado = "notificacion_enviada";
  }
  const resumen: Record<string, number> = {};
  await reenviarGrupos(db, config, [s], await leerLineas(db, [id]), "manual", false, (k, n = 1) => { resumen[k] = (resumen[k] ?? 0) + n; });
  await db.rpc("entregas_anotar", { p_solicitud: id, p_accion: "reenvio_manual", p_detalle: resumen, p_actor: actor });
  revalidatePath(RUTA_ENTREGAS, "layout");
  if (resumen.correosConError) return { estado: "error", mensaje: "No se pudo enviar el correo. Revisa el detalle en las notificaciones." };
  if (!resumen.correosEnviados) return { estado: "error", mensaje: "No había líneas pendientes para reenviar." };
  return { estado: "ok", mensaje: "Solicitud reenviada con un enlace nuevo." };
}

/** Tiempos de un proveedor (lead time y aviso) y si recibe notificaciones. */
export async function guardarProveedor(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const bloqueo = await exigir("entregas.configurar");
  if (bloqueo) return bloqueo;
  const id = entero(formData.get("id"), 1, 2_147_483_647);
  const lead = entero(formData.get("leadTime"), 0, 365);
  const aviso = entero(formData.get("aviso"), 0, 120);
  const activo = formData.get("activo") === "si";
  const observacion = texto(formData.get("observacion"), 500) || null;
  if (!id) return { estado: "error", mensaje: "No se identificó el proveedor." };
  if (lead === undefined || aviso === undefined) return { estado: "error", mensaje: "Escribe días enteros: lead time entre 0 y 365, aviso entre 0 y 120." };
  if (activo && (lead === null || aviso === null)) return { estado: "error", mensaje: "Para activar las notificaciones escribe el lead time y el tiempo de aviso." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("entregas_proveedores")
    .update({ lead_time_dias: lead, aviso_dias: aviso, notificaciones_activas: activo, observacion }).eq("id", id).select("codigo_proveedor");
  if (error) {
    console.error("No se pudo guardar el proveedor", id, error.code, error.message);
    return { estado: "error", mensaje: error.code === "23514" ? "Para activar las notificaciones el proveedor necesita código de SAP y tiempos." : ERROR_GUARDAR };
  }
  if (!data?.length) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  revalidatePath(RUTA_ENTREGAS, "layout");
  return { estado: "ok", mensaje: "Tiempos guardados." };
}

/** Configuración general del seguimiento (fila única). */
export async function guardarConfig(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const bloqueo = await exigir("entregas.configurar");
  if (bloqueo) return bloqueo;
  const correo = (nombre: string) => texto(formData.get(nombre), 200).toLowerCase() || null;
  const remitente = correo("remitente");
  const organizadora = correo("organizadora");
  const almacen = correo("almacen");
  const compras = listaCorreos(formData.get("compras"));
  const prueba = listaCorreos(formData.get("prueba"));
  for (const [c, etiqueta] of [[remitente, "buzón remitente"], [organizadora, "cuenta organizadora"], [almacen, "correo de Almacén MP"]] as const) {
    if (c && !CORREO_FIRPLAK.test(c)) return { estado: "error", mensaje: `El ${etiqueta} debe ser una cuenta @firplak.com.` };
  }
  if (compras.some((c) => !CORREO.test(c))) return { estado: "error", mensaje: "Revisa los correos de Compras: uno no es válido." };
  if (prueba.some((c) => !CORREO_FIRPLAK.test(c))) return { estado: "error", mensaje: "Los correos de prueba deben ser cuentas @firplak.com." };

  const hora = texto(formData.get("hora"), 5);
  const horaEvento = texto(formData.get("horaEvento"), 5);
  if (!HORA.test(hora)) return { estado: "error", mensaje: "Escribe la hora de ejecución en formato 24 horas, por ejemplo 07:00." };
  if (horaEvento && !HORA.test(horaEvento)) return { estado: "error", mensaje: "Escribe la hora del evento en formato 24 horas, por ejemplo 08:00." };
  const vigencia = entero(formData.get("vigencia"), 1, 60);
  const recordatorioHoras = entero(formData.get("recordatorioHoras"), 1, 168);
  const maxRecordatorios = entero(formData.get("maxRecordatorios"), 0, 10);
  const duracion = entero(formData.get("duracion"), 15, 480);
  if (!vigencia || !recordatorioHoras || maxRecordatorios === null || maxRecordatorios === undefined || !duracion) {
    return { estado: "error", mensaje: "Revisa los números: vigencia 1–60 días, recordatorio 1–168 horas, máximo 0–10 recordatorios, evento 15–480 minutos." };
  }
  const asunto = texto(formData.get("asunto"), 200);
  if (asunto.length < 5) return { estado: "error", mensaje: "Escribe el asunto del correo." };
  const tipoDias = formData.get("tipoDias") === "habiles" ? "habiles" : "calendario";
  const correosActivos = formData.get("correosActivos") === "si";
  const modoPruebas = formData.get("modoPruebas") === "si";
  if (correosActivos && !remitente) return { estado: "error", mensaje: "Para activar los correos indica el buzón remitente." };
  if (modoPruebas && !prueba.length) return { estado: "error", mensaje: "En modo de pruebas indica al menos un correo de prueba." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("entregas_config").update({
    correo_remitente: remitente, cuenta_organizadora: organizadora, correo_almacen_mp: almacen, correos_compras: compras,
    hora_ejecucion: hora, tipo_dias: tipoDias, vigencia_enlace_dias: vigencia, recordatorio_horas: recordatorioHoras,
    max_recordatorios: maxRecordatorios, avisar_compras_sin_respuesta: formData.get("avisarCompras") === "si",
    usar_fecha_estimada: formData.get("fechaEstimada") === "si", duracion_evento_min: duracion, hora_evento_defecto: horaEvento || null,
    correos_activos: correosActivos, eventos_activos: formData.get("eventosActivos") === "si",
    modo_pruebas: modoPruebas, correos_prueba: prueba, asunto_plantilla: asunto,
  }).eq("id", 1).select("id");
  if (error) {
    console.error("No se pudo guardar la configuración de entregas", error.code, error.message);
    return { estado: "error", mensaje: ERROR_GUARDAR };
  }
  if (!data?.length) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  revalidatePath(RUTA_ENTREGAS, "layout");
  return { estado: "ok", mensaje: "Configuración guardada." };
}

/** Ejecuta el motor ahora (sin esperar la hora programada). */
export async function ejecutarAhora(): Promise<EstadoAccion> {
  const bloqueo = await exigir("entregas.configurar");
  if (bloqueo) return bloqueo;
  const r = await ejecutarMotor("manual", { forzarHora: true });
  revalidatePath(RUTA_ENTREGAS, "layout");
  if (r.estado === "omitida") return { estado: "error", mensaje: "Ya hay una ejecución en curso. Espera unos minutos." };
  if (r.estado === "error") return { estado: "error", mensaje: `La ejecución terminó con error: ${r.error}` };
  const partes = Object.entries(r.resumen).filter(([k]) => k !== "cargaSap").map(([k, v]) => `${k}: ${v}`);
  return { estado: "ok", mensaje: partes.length ? `Ejecución terminada. ${partes.join(" · ")}` : "Ejecución terminada sin cambios." };
}
