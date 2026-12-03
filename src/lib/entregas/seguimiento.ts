import "server-only";
import type { Db } from "@/lib/supabase/servicio";
import { formatDateLong } from "@/lib/format";
import { correoInterno, htmlEvento, numeroOcs, urlApp, type Dato } from "./correos";
import { leerConfig, leerLineas, normalizarSolicitud } from "./datos";
import { notificarCorreo, notificarEvento } from "./notificar";
import { COLUMNAS_SOLICITUD, RUTA_ENTREGAS, fechaVigente, type LineaSolicitud, type Solicitud } from "./types";

// Lo que pasa después de una respuesta del proveedor o de una decisión de Compras:
// evento de calendario (Teams) y avisos por correo a Almacén MP y Compras. Idempotente por clave.

const detalle = (id: string) => `${urlApp()}${RUTA_ENTREGAS}/solicitud?id=${id}`;
const referencias = (lineas: LineaSolicitud[]) => new Set(lineas.map((l) => l.codigo_articulo)).size;

async function cargar(db: Db, id: string) {
  const { data, error } = await db.from("entregas_solicitudes").select(COLUMNAS_SOLICITUD).eq("id", id).single();
  if (error || !data) throw new Error(`No se encontró la solicitud ${id}.`);
  const s = normalizarSolicitud(data as Solicitud);
  const lineas = ((await leerLineas(db, [id])).get(id) ?? []).filter((l) => l.estado_linea !== "cancelada");
  return { s, lineas };
}

async function crearOActualizarEvento(db: Db, s: Solicitud, lineas: LineaSolicitud[], clave: string) {
  const config = await leerConfig(db);
  if (!config.correo_almacen_mp) return "omitido";
  const fecha = fechaVigente(s);
  const hora = s.hora_estimada ?? config.hora_evento_defecto;
  const oc = numeroOcs(lineas).join(", ");
  const r = await notificarEvento(db, config, {
    solicitudId: s.id,
    clave,
    eventoExistente: s.evento_id,
    evento: {
      asistentes: [config.correo_almacen_mp],
      asunto: `Recepción confirmada | ${s.nombre_proveedor} | OC ${oc}`,
      html: htmlEvento(s, fecha, s.hora_estimada, lineas, detalle(s.id)),
      fecha,
      hora,
      duracionMin: config.duracion_evento_min,
      idTransaccion: `${s.id}-${fecha}`.slice(0, 64),
    },
  });
  if (r.resultado === "enviado" && r.id) {
    await db.from("entregas_solicitudes").update({ evento_id: r.id, evento_link: r.link ?? null }).eq("id", s.id);
    await db.rpc("entregas_anotar", { p_solicitud: s.id, p_accion: s.evento_id ? "evento_actualizado" : "evento_creado", p_detalle: { evento_id: r.id, fecha, hora }, p_actor: "sistema" });
  }
  return r.resultado;
}

/** El proveedor confirmó: evento para Almacén MP y correo informativo. */
export async function trasConfirmacion(db: Db, id: string) {
  const { s, lineas } = await cargar(db, id);
  const config = await leerConfig(db);
  const evento = await crearOActualizarEvento(db, s, lineas, `evento:${s.id}:${s.fecha_entrega}`);
  const oc = numeroOcs(lineas).join(", ");
  const datos: Dato[] = [
    ["Proveedor", s.nombre_proveedor], ["Orden de compra", oc], ["Fecha de entrega", formatDateLong(fechaVigente(s))],
    ["Hora estimada", s.hora_estimada ?? "Pendiente de confirmación"], ["Referencias pendientes", String(referencias(lineas))], ["Estado", "Entrega confirmada"],
  ];
  const correo = config.correo_almacen_mp ? await notificarCorreo(db, config, {
    solicitudId: s.id, tipo: "aviso_almacen", para: [config.correo_almacen_mp], clave: `aviso_almacen:confirmada:${s.id}`,
    asunto: `Entrega confirmada | ${s.nombre_proveedor} | OC ${oc}`,
    html: (aviso) => correoInterno("ENTREGA DE MERCANCÍA CONFIRMADA",
      [`El proveedor <strong>${s.nombre_proveedor.replace(/[<>&]/g, "")}</strong> ha confirmado que realizará la entrega de la mercancía correspondiente a la orden de compra ${oc}.`,
       "Por favor, tener presente esta información para la planificación de la recepción de materiales.",
       evento === "enviado" ? "Se ha generado automáticamente un evento en su calendario." : ""].filter(Boolean),
      datos, lineas, { texto: "Ver detalle de la entrega", href: detalle(s.id) }, aviso),
  }) : "omitido";
  return { evento, correo };
}

/** El proveedor pidió reprogramar: aviso a Compras (debe aprobar) y a Almacén MP (informativo). */
export async function trasReprogramacion(db: Db, id: string) {
  const { s, lineas } = await cargar(db, id);
  const config = await leerConfig(db);
  const oc = numeroOcs(lineas).join(", ");
  const datos: Dato[] = [
    ["Proveedor", s.nombre_proveedor], ["Orden de compra", oc], ["Fecha programada", formatDateLong(s.fecha_entrega)],
    ["Nueva fecha propuesta", s.nueva_fecha_propuesta ? formatDateLong(s.nueva_fecha_propuesta) : "—"],
    ["Diferencia", `${s.diferencia_dias ?? 0} días`], ["Hora estimada", s.hora_estimada ?? "No indicada"], ["Motivo", s.motivo_reprogramacion ?? "—"],
    ...(s.observaciones ? ([["Observaciones", s.observaciones]] as Dato[]) : []),
  ];
  const html = (titulo: string, texto: string) => (aviso?: string) => correoInterno(titulo, [texto], datos, lineas, { texto: "Revisar la solicitud", href: detalle(s.id) }, aviso);
  const compras = config.correos_compras.length ? await notificarCorreo(db, config, {
    solicitudId: s.id, tipo: "aviso_compras", para: config.correos_compras, clave: `aviso_compras:reprogramacion:${s.id}`,
    asunto: `Reprogramación solicitada | ${s.nombre_proveedor} | OC ${oc}`,
    html: html("REPROGRAMACIÓN DE ENTREGA SOLICITADA", "El proveedor propone una nueva fecha de entrega. La fecha de SAP no cambia: la nueva fecha queda pendiente de aprobación de Compras en la plataforma."),
  }) : "omitido";
  const almacen = config.correo_almacen_mp ? await notificarCorreo(db, config, {
    solicitudId: s.id, tipo: "aviso_almacen", para: [config.correo_almacen_mp], clave: `aviso_almacen:reprogramacion:${s.id}`,
    asunto: `Cambio de fecha propuesto | ${s.nombre_proveedor} | OC ${oc}`,
    html: html("CAMBIO DE FECHA DE ENTREGA PROPUESTO", "El proveedor propuso una nueva fecha de entrega. Está pendiente de aprobación de Compras; le avisaremos cuando se decida."),
  }) : "omitido";
  return { compras, almacen };
}

/** Compras decidió: si aprueba, se crea o actualiza el evento con la nueva fecha; en ambos casos se avisa a Almacén MP. */
export async function trasDecision(db: Db, id: string) {
  const { s, lineas } = await cargar(db, id);
  const config = await leerConfig(db);
  const aprobada = s.estado === "reprogramacion_aprobada";
  const evento = aprobada ? await crearOActualizarEvento(db, s, lineas, `evento:${s.id}:${fechaVigente(s)}`) : "omitido";
  const oc = numeroOcs(lineas).join(", ");
  const datos: Dato[] = [
    ["Proveedor", s.nombre_proveedor], ["Orden de compra", oc],
    ["Fecha de entrega", formatDateLong(aprobada ? fechaVigente(s) : s.fecha_entrega)],
    ["Decisión", aprobada ? "Reprogramación aprobada" : "Reprogramación rechazada"], ["Decidido por", s.decidido_por ?? "—"],
    ...(s.comentario_decision ? ([["Comentario", s.comentario_decision]] as Dato[]) : []),
  ];
  const correo = config.correo_almacen_mp ? await notificarCorreo(db, config, {
    solicitudId: s.id, tipo: "aviso_almacen", para: [config.correo_almacen_mp], clave: `aviso_almacen:decision:${s.id}:${s.estado}`,
    asunto: `${aprobada ? "Reprogramación aprobada" : "Reprogramación rechazada"} | ${s.nombre_proveedor} | OC ${oc}`,
    html: (aviso) => correoInterno(aprobada ? "REPROGRAMACIÓN APROBADA" : "REPROGRAMACIÓN RECHAZADA",
      [aprobada ? "Compras aprobó la nueva fecha de entrega propuesta por el proveedor." : "Compras rechazó la nueva fecha propuesta: se mantiene la fecha programada en la orden de compra."],
      datos, lineas, { texto: "Ver detalle de la entrega", href: detalle(s.id) }, aviso),
  }) : "omitido";
  return { evento, correo };
}
