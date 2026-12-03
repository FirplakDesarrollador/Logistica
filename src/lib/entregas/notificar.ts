import "server-only";
import type { Db } from "@/lib/supabase/servicio";
import { crearEvento, actualizarEvento, enviarCorreo, ErrorGraph, type Evento } from "./graph";
import type { ConfigEntregas } from "./types";

// Toda notificación pasa por aquí: queda en logistica.entregas_notificaciones con una clave única
// (no se envía dos veces lo mismo) y, en modo de pruebas, se redirige a los correos de prueba.

export type Tipo = "solicitud" | "recordatorio" | "aviso_compras" | "aviso_almacen" | "evento" | "sin_respuesta";
const MAX_INTENTOS = 5;

export type Destino = { para: string[]; real: string[] | null; aviso: string | undefined };

/** Destinatarios efectivos: en modo de pruebas todo va a los correos de prueba (y se anota a quién iba). */
export function destino(config: ConfigEntregas, para: string[]): Destino {
  const limpios = [...new Set(para.map((c) => c.trim().toLowerCase()).filter(Boolean))];
  if (!config.modo_pruebas) return { para: limpios, real: null, aviso: undefined };
  return {
    para: config.correos_prueba,
    real: limpios,
    aviso: `<strong>MODO DE PRUEBAS.</strong> En producción este correo iría a: ${limpios.map((c) => c.replace(/[<>&"]/g, "")).join(", ") || "(sin destinatario)"}`,
  };
}

type Registro = { id: number; estado: string; intentos: number };

/** Reserva la notificación por su clave. Devuelve null si ya se envió o agotó los intentos. */
async function reservar(db: Db, fila: { solicitud_id: string | null; tipo: Tipo; canal: "correo" | "calendario"; destinatario: string; destinatario_real: string | null; clave: string }): Promise<Registro | null> {
  const { data: existente } = await db.from("entregas_notificaciones").select("id, estado, intentos").eq("clave", fila.clave).maybeSingle();
  if (existente) {
    if (existente.estado === "enviado" || existente.estado === "omitido" || existente.intentos >= MAX_INTENTOS) return null;
    return existente as Registro;
  }
  const { data, error } = await db.from("entregas_notificaciones").insert(fila).select("id, estado, intentos").single();
  if (error) {
    if (error.code === "23505") return null; // otra ejecución la tomó
    throw new Error(`No se pudo registrar la notificación: ${error.message}`);
  }
  return data as Registro;
}

async function cerrar(db: Db, r: Registro, ok: boolean, error?: unknown, idExterno?: string | null) {
  await db.from("entregas_notificaciones").update({
    estado: ok ? "enviado" : "error",
    intentos: r.intentos + 1,
    error: ok ? null : (error instanceof Error ? error.message : String(error)).slice(0, 1000),
    id_externo: idExterno ?? null,
    enviado_el: ok ? new Date().toISOString() : null,
  }).eq("id", r.id);
}

export type Resultado = "enviado" | "omitido" | "error" | "ya-enviado";

export async function notificarCorreo(db: Db, config: ConfigEntregas, n: {
  solicitudId: string | null; tipo: Tipo; para: string[]; clave: string; asunto: string; html: (aviso?: string) => string;
}): Promise<Resultado> {
  if (!config.correos_activos) return "omitido";
  if (!config.correo_remitente) throw new Error("Falta el correo remitente en la configuración.");
  const d = destino(config, n.para);
  if (d.para.length === 0) return "omitido";
  const r = await reservar(db, { solicitud_id: n.solicitudId, tipo: n.tipo, canal: "correo", destinatario: d.para.join("; "), destinatario_real: d.real?.join("; ") ?? null, clave: n.clave });
  if (!r) return "ya-enviado";
  try {
    await enviarCorreo({ de: config.correo_remitente, para: d.para, asunto: config.modo_pruebas ? `[PRUEBA] ${n.asunto}` : n.asunto, html: n.html(d.aviso) });
    await cerrar(db, r, true);
    return "enviado";
  } catch (e) {
    console.error("Correo no enviado", n.tipo, n.clave, e instanceof ErrorGraph ? `${e.status} ${e.codigo ?? ""}` : "", e instanceof Error ? e.message : e);
    await cerrar(db, r, false, e);
    return "error";
  }
}

/** Crea el evento (o actualiza el existente) en el calendario de la cuenta organizadora. */
export async function notificarEvento(db: Db, config: ConfigEntregas, n: {
  solicitudId: string; clave: string; eventoExistente: string | null; evento: Omit<Evento, "organizador" | "asistentes" | "teams"> & { asistentes: string[] };
}): Promise<{ resultado: Resultado; id?: string; link?: string | null }> {
  if (!config.eventos_activos) return { resultado: "omitido" };
  if (!config.cuenta_organizadora) throw new Error("Falta la cuenta organizadora en la configuración.");
  const d = destino(config, n.evento.asistentes);
  const r = await reservar(db, { solicitud_id: n.solicitudId, tipo: "evento", canal: "calendario", destinatario: d.para.join("; "), destinatario_real: d.real?.join("; ") ?? null, clave: n.clave });
  if (!r) return { resultado: "ya-enviado" };
  const evento: Evento = {
    ...n.evento,
    organizador: config.cuenta_organizadora,
    asistentes: d.para,
    teams: true,
    asunto: config.modo_pruebas ? `[PRUEBA] ${n.evento.asunto}` : n.evento.asunto,
    html: d.aviso ? `<p>${d.aviso}</p>${n.evento.html}` : n.evento.html,
  };
  try {
    const hecho = n.eventoExistente ? await actualizarEvento(n.eventoExistente, evento) : await crearEvento(evento);
    await cerrar(db, r, true, undefined, hecho.id);
    return { resultado: "enviado", ...hecho };
  } catch (e) {
    console.error("Evento no creado", n.clave, e instanceof Error ? e.message : e);
    await cerrar(db, r, false, e);
    return { resultado: "error" };
  }
}
