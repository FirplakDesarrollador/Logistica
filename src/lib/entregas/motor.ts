import "server-only";
import type { Db } from "@/lib/supabase/servicio";
import { hoyColombia } from "@/lib/consulta";
import { formatDateLong } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/servicio";
import { leerReporteFresco } from "@/lib/vab-mp/api";
import type { ApiFila, ApiReporte } from "@/lib/vab-mp/types";
import { asuntoSolicitud, correoInterno, correoSolicitud, numeroOcs, urlApp, type GrupoCorreo } from "./correos";
import { leerConfig, leerCorreosEditados, leerLineas, leerProveedores, leerSolicitudes, separarCorreos } from "./datos";
import { horaColombia, restarDias, sumarDiasTipo } from "./fechas";
import { notificarCorreo } from "./notificar";
import { nuevoToken } from "./token";
import { ESTADOS_ACTIVOS, RUTA_ENTREGAS, fechaVigente, type ConfigEntregas, type EstadoSolicitud, type LineaSolicitud, type Solicitud } from "./types";

// Motor diario del seguimiento de entregas. Lo dispara pg_cron (Supabase) cada hora entre las 7:00 y las 18:00
// por POST /api/entregas/motor; también se puede ejecutar a mano desde la configuración. Es seguro repetirlo:
//   - una sola ejecución a la vez (índice único de «corriendo»),
//   - una línea con la misma fecha de entrega nunca entra en dos solicitudes,
//   - cada correo tiene una clave única en entregas_notificaciones.
// No escribe en SAP: solo lee la foto del VAB MP (reporting-api).

export type ResumenMotor = Record<string, number | string>;

const clave = (docEntry: number, lineNum: number) => `${docEntry}:${lineNum}`;
const abierta = (f: ApiFila) => f.orderStatus === "Abierta" && f.lineStatus === "Abierta" && (f.pending ?? 0) > 0;

export async function ejecutarMotor(origen: "cron" | "manual", opciones: { forzarHora?: boolean } = {}): Promise<{ estado: string; resumen: ResumenMotor; error?: string }> {
  const db = createServiceClient();
  // Libera ejecuciones que quedaron colgadas (el servidor se cayó a mitad de camino).
  await db.from("entregas_ejecuciones").update({ estado: "error", fin: new Date().toISOString(), error: "Abandonada: no terminó en 30 minutos." })
    .eq("estado", "corriendo").lt("inicio", new Date(Date.now() - 30 * 60_000).toISOString());
  const { data: ejecucion, error: errorBloqueo } = await db.from("entregas_ejecuciones").insert({ origen }).select("id").single();
  if (errorBloqueo) {
    if (errorBloqueo.code === "23505") return { estado: "omitida", resumen: { motivo: "Ya hay una ejecución en curso." } };
    throw new Error(`No se pudo iniciar la ejecución: ${errorBloqueo.message}`);
  }

  const resumen: ResumenMotor = {};
  const sumar = (k: string, n = 1) => { resumen[k] = (Number(resumen[k]) || 0) + n; };
  try {
    const config = await leerConfig(db);
    const hoy = hoyColombia();
    const reporte = await leerReporteFresco();
    resumen.cargaSap = reporte.loadedAt ?? "sin fecha";
    const porLinea = new Map(reporte.rows.map((f) => [clave(f.docEntry, f.lineNum), f]));

    await conciliar(db, hoy, porLinea, sumar);
    const esHora = opciones.forzarHora || horaColombia() >= config.hora_ejecucion;
    if (!config.correos_activos) resumen.correos = "apagados en la configuración";
    else if (!esHora) resumen.correos = `antes de la hora de ejecución (${config.hora_ejecucion})`;
    else {
      await crearSolicitudes(db, config, hoy, reporte, sumar);
      await reintentar(db, config, hoy, sumar);
      await recordar(db, config, hoy, sumar);
    }
    await vencer(db, config, hoy, sumar);

    await db.from("entregas_ejecuciones").update({ estado: "ok", fin: new Date().toISOString(), resumen }).eq("id", ejecucion.id);
    return { estado: "ok", resumen };
  } catch (e) {
    const mensaje = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
    console.error("Motor de entregas con error", mensaje);
    await db.from("entregas_ejecuciones").update({ estado: "error", fin: new Date().toISOString(), resumen, error: mensaje }).eq("id", ejecucion.id);
    return { estado: "error", resumen, error: mensaje };
  }
}

/** 1. Compara las solicitudes vivas con SAP: recepciones, cierres, cancelaciones y cambios de fecha. */
async function conciliar(db: Db, hoy: string, porLinea: Map<string, ApiFila>, sumar: (k: string, n?: number) => void) {
  const vivas = await leerSolicitudes(db, ESTADOS_ACTIVOS);
  if (!vivas.length) return;
  const lineas = await leerLineas(db, vivas.map((s) => s.id));
  for (const s of vivas) {
    const propias = lineas.get(s.id) ?? [];
    if (!propias.length) continue;
    const nuevas: LineaSolicitud[] = [];
    for (const l of propias) {
      const sap = porLinea.get(clave(l.doc_entry, l.line_num));
      let estado: LineaSolicitud["estado_linea"];
      if (!sap) estado = "cancelada";                                         // OC cancelada o fuera del informe
      else if (sap.lineStatus === "Cerrada" || sap.orderStatus === "Cerrada") estado = sap.received > 0 ? "completada" : "cancelada";
      else if (sap.lineDueDate && sap.lineDueDate !== l.fecha_entrega && !s.fecha_estimada) estado = "cambiada";
      else if (sap.received > l.recibido && (sap.pending ?? 0) > 0) estado = "parcial";
      else estado = l.estado_linea === "cambiada" ? "pendiente" : l.estado_linea === "parcial" ? "parcial" : "pendiente";
      const recibido = sap?.received ?? l.recibido;
      const pendiente = sap ? Math.max(0, sap.pending ?? sap.quantity - sap.received) : l.pendiente;
      if (estado !== l.estado_linea || recibido !== l.recibido || pendiente !== l.pendiente) {
        await db.from("entregas_solicitud_lineas").update({ estado_linea: estado, recibido, pendiente })
          .eq("solicitud_id", s.id).eq("doc_entry", l.doc_entry).eq("line_num", l.line_num);
        sumar("lineasActualizadas");
      }
      nuevas.push({ ...l, estado_linea: estado, recibido, pendiente });
    }

    const conteo = (e: LineaSolicitud["estado_linea"]) => nuevas.filter((l) => l.estado_linea === e).length;
    const total = nuevas.length;
    let estado: EstadoSolicitud | null = null;
    let motivo = "";
    if (conteo("cancelada") === total) { estado = "cancelada"; motivo = "Las líneas ya no están abiertas en SAP (orden cancelada o cerrada sin recepción)."; }
    else if (conteo("completada") + conteo("cancelada") === total) { estado = "entrega_completada"; motivo = "Todas las líneas recibidas en SAP."; }
    else if (s.estado === "notificacion_enviada" && conteo("cambiada") + conteo("cancelada") + conteo("completada") === total) {
      estado = "cancelada"; motivo = "La fecha de entrega cambió en SAP: se enviará una nueva solicitud con la fecha actual.";
    } else if (s.estado !== "notificacion_enviada" && s.estado !== "pendiente_notificacion" && conteo("completada") + conteo("parcial") > 0) {
      estado = "entrega_parcial"; motivo = "Recepción parcial en SAP.";
    } else if ((s.estado === "entrega_confirmada" || s.estado === "reprogramacion_aprobada") && fechaVigente(s) < hoy) {
      estado = "entrega_vencida"; motivo = "Pasó la fecha confirmada y no hay recepción en SAP.";
    }
    if (estado && estado !== s.estado) {
      // La condición sobre el estado anterior evita pisar una respuesta del proveedor que llegó mientras tanto.
      const { data } = await db.from("entregas_solicitudes").update({ estado }).eq("id", s.id).eq("estado", s.estado).select("id");
      if (data?.length) {
        await db.rpc("entregas_anotar", { p_solicitud: s.id, p_accion: "conciliacion_sap", p_detalle: { motivo, de: s.estado, a: estado }, p_actor: "sistema" });
        sumar(`a_${estado}`);
      }
    }
  }
}

type Candidata = { fila: ApiFila; fecha: string; estimada: boolean; fechaNotificacion: string };

/** 2. Crea las solicitudes del día (proveedor + destinatario + fecha) y envía un correo por proveedor y destinatario. */
async function crearSolicitudes(db: Db, config: ConfigEntregas, hoy: string, reporte: ApiReporte, sumar: (k: string, n?: number) => void) {
  const proveedores = new Map((await leerProveedores(db)).filter((p) => p.notificaciones_activas && p.codigo_proveedor).map((p) => [p.codigo_proveedor!, p]));
  const correosEditados = await leerCorreosEditados(db);

  const candidatas: Candidata[] = [];
  for (const fila of reporte.rows) {
    if (!abierta(fila)) continue;
    const p = proveedores.get(fila.supplierCode);
    if (!p || p.aviso_dias === null || p.lead_time_dias === null) continue;
    let fecha = fila.lineDueDate;
    let estimada = false;
    if (!fecha) {
      if (!config.usar_fecha_estimada || !fila.postingDate) { sumar("sinFechaDeEntrega"); continue; }
      fecha = sumarDiasTipo(fila.postingDate, p.lead_time_dias, config.tipo_dias);
      estimada = true;
    }
    const fechaNotificacion = restarDias(fecha, p.aviso_dias, config.tipo_dias);
    if (fechaNotificacion > hoy || fecha < hoy) continue;
    candidatas.push({ fila, fecha, estimada, fechaNotificacion });
  }
  if (!candidatas.length) return;

  // Excluye líneas que ya están en una solicitud con la misma fecha (idempotencia).
  const ya = new Set<string>();
  const docs = [...new Set(candidatas.map((c) => c.fila.docEntry))];
  for (let i = 0; i < docs.length; i += 200) {
    const { data, error } = await db.from("entregas_solicitud_lineas").select("doc_entry, line_num, fecha_entrega").in("doc_entry", docs.slice(i, i + 200));
    if (error) throw new Error(`No se pudieron leer las líneas ya solicitadas: ${error.message}`);
    for (const l of data ?? []) ya.add(`${l.doc_entry}:${l.line_num}:${l.fecha_entrega}`);
  }

  // proveedor → destinatario → fecha → líneas
  const grupos = new Map<string, { codigo: string; nombre: string; para: string[]; porFecha: Map<string, Candidata[]> }>();
  for (const c of candidatas) {
    if (ya.has(`${c.fila.docEntry}:${c.fila.lineNum}:${c.fecha}`)) continue;
    const codigo = c.fila.supplierCode;
    const sap = reporte.suppliers[codigo];
    const editado = correosEditados.get(codigo);
    const para = separarCorreos(editado !== undefined && editado !== null ? editado : sap?.email);
    if (!para.length) { sumar("lineasSinCorreoDelProveedor"); continue; }
    const k = `${codigo}|${para.join(";")}`;
    const g = grupos.get(k) ?? { codigo, nombre: sap?.name ?? codigo, para, porFecha: new Map<string, Candidata[]>() };
    g.porFecha.set(c.fecha, [...(g.porFecha.get(c.fecha) ?? []), c]);
    grupos.set(k, g);
  }

  const vence = new Date(Date.now() + config.vigencia_enlace_dias * 86_400_000).toISOString();
  for (const g of grupos.values()) {
    const correo: GrupoCorreo[] = [];
    const ids: string[] = [];
    for (const [fecha, lista] of [...g.porFecha].sort(([a], [b]) => a.localeCompare(b))) {
      const { token, hash } = nuevoToken();
      const { data: s, error } = await db.from("entregas_solicitudes").insert({
        codigo_proveedor: g.codigo, nombre_proveedor: g.nombre, destinatario: g.para.join("; "), fecha_entrega: fecha,
        fecha_estimada: lista.some((c) => c.estimada), fecha_notificacion: lista[0].fechaNotificacion,
        token_hash: hash, token_expira: vence,
      }).select("id").single();
      if (error || !s) throw new Error(`No se pudo crear la solicitud: ${error?.message}`);
      const lineas: LineaSolicitud[] = lista.map(({ fila: f }) => ({
        solicitud_id: s.id, doc_entry: f.docEntry, line_num: f.lineNum, numero_oc: f.orderNumber, numero_linea: f.lineNumber,
        fecha_oc: f.postingDate, codigo_articulo: f.itemCode, descripcion: f.itemDescription, cantidad: f.quantity, recibido: f.received,
        pendiente: Math.max(0, f.pending ?? f.quantity - f.received), unidad: f.unitOfMeasure ?? null, almacen: f.warehouse || null,
        fecha_entrega: fecha, estado_linea: "pendiente",
      }));
      const { error: errorLineas } = await db.from("entregas_solicitud_lineas").insert(lineas);
      if (errorLineas) {
        await db.from("entregas_solicitudes").update({ estado: "cancelada" }).eq("id", s.id);
        await db.rpc("entregas_anotar", { p_solicitud: s.id, p_accion: "error_creacion", p_detalle: { error: errorLineas.message }, p_actor: "sistema" });
        sumar("solicitudesConError");
        continue;
      }
      ids.push(s.id);
      correo.push({ solicitud: { fecha_entrega: fecha }, lineas, token });
      sumar("solicitudesCreadas");
      sumar("lineasSolicitadas", lineas.length);
    }
    if (!ids.length) continue;
    await enviarSolicitud(db, config, g.nombre, g.para, ids, correo, `solicitud:${[...ids].sort().join(",")}`, false, sumar);
  }
}

async function enviarSolicitud(db: Db, config: ConfigEntregas, nombre: string, para: string[], ids: string[], grupos: GrupoCorreo[], claveCorreo: string, recordatorio: boolean, sumar: (k: string, n?: number) => void) {
  const lineas = grupos.flatMap((g) => g.lineas);
  const resultado = await notificarCorreo(db, config, {
    solicitudId: ids[0], tipo: recordatorio ? "recordatorio" : "solicitud", para, clave: claveCorreo,
    asunto: asuntoSolicitud(config.asunto_plantilla, lineas),
    html: (aviso) => correoSolicitud(nombre, grupos, { recordatorio, aviso }),
  });
  const ahora = new Date().toISOString();
  if (resultado === "enviado" || resultado === "ya-enviado") {
    if (!recordatorio) await db.from("entregas_solicitudes").update({ estado: "notificacion_enviada", enviado_el: ahora }).in("id", ids).in("estado", ["pendiente_notificacion", "error_notificacion"]);
    sumar(recordatorio ? "recordatoriosEnviados" : "correosEnviados");
  } else if (resultado === "error") {
    if (!recordatorio) await db.from("entregas_solicitudes").update({ estado: "error_notificacion" }).in("id", ids).eq("estado", "pendiente_notificacion");
    sumar("correosConError");
  }
  return resultado;
}

/** 3. Reintenta solicitudes cuyo correo falló (nuevo enlace; máximo 5 intentos por correo). */
async function reintentar(db: Db, config: ConfigEntregas, hoy: string, sumar: (k: string, n?: number) => void) {
  let fallidas = (await leerSolicitudes(db, ["error_notificacion", "pendiente_notificacion"])).filter((s) => s.fecha_entrega >= hoy);
  if (!fallidas.length) return;
  // Máximo 5 correos fallidos por solicitud: después queda en «Error de notificación» para revisión manual.
  const { data: errores } = await db.from("entregas_notificaciones").select("solicitud_id").eq("estado", "error").in("solicitud_id", fallidas.map((s) => s.id));
  const fallos = new Map<string, number>();
  for (const e of errores ?? []) fallos.set(e.solicitud_id as string, (fallos.get(e.solicitud_id as string) ?? 0) + 1);
  fallidas = fallidas.filter((s) => (fallos.get(s.id) ?? 0) < 5);
  if (!fallidas.length) return;
  const lineas = await leerLineas(db, fallidas.map((s) => s.id));
  await reenviarGrupos(db, config, fallidas, lineas, "reintento", false, sumar);
}

/** 4. Recordatorios a quien no ha respondido (frecuencia y máximo configurables). */
async function recordar(db: Db, config: ConfigEntregas, hoy: string, sumar: (k: string, n?: number) => void) {
  if (config.max_recordatorios <= 0) return;
  const limite = Date.now() - config.recordatorio_horas * 3_600_000;
  const pendientes = (await leerSolicitudes(db, ["notificacion_enviada"])).filter((s) =>
    s.fecha_entrega > hoy && s.recordatorios < config.max_recordatorios && Date.parse(s.ultimo_recordatorio_el ?? s.enviado_el ?? s.creado_el) <= limite);
  if (!pendientes.length) return;
  const lineas = await leerLineas(db, pendientes.map((s) => s.id));
  await reenviarGrupos(db, config, pendientes, lineas, "recordatorio", true, sumar);
}

/** Reenvía agrupando por proveedor y destinatario, con un enlace nuevo por solicitud (el anterior deja de servir). */
export async function reenviarGrupos(db: Db, config: ConfigEntregas, solicitudes: Solicitud[], lineas: Map<string, LineaSolicitud[]>, motivo: string, recordatorio: boolean, sumar: (k: string, n?: number) => void) {
  const grupos = new Map<string, Solicitud[]>();
  for (const s of solicitudes) grupos.set(`${s.codigo_proveedor}|${s.destinatario}`, [...(grupos.get(`${s.codigo_proveedor}|${s.destinatario}`) ?? []), s]);
  const vence = new Date(Date.now() + config.vigencia_enlace_dias * 86_400_000).toISOString();
  for (const lista of grupos.values()) {
    const correo: GrupoCorreo[] = [];
    for (const s of lista.sort((a, b) => a.fecha_entrega.localeCompare(b.fecha_entrega))) {
      const propias = (lineas.get(s.id) ?? []).filter((l) => l.estado_linea === "pendiente" || l.estado_linea === "parcial");
      if (!propias.length) continue;
      const { token, hash } = nuevoToken();
      await db.from("entregas_solicitudes").update({ token_hash: hash, token_expira: vence }).eq("id", s.id);
      correo.push({ solicitud: s, lineas: propias, token });
    }
    if (!correo.length) continue;
    const ids = lista.map((s) => s.id);
    const n = recordatorio ? Math.max(...lista.map((s) => s.recordatorios)) + 1 : Date.now();
    const resultado = await enviarSolicitud(db, config, lista[0].nombre_proveedor, separarCorreos(lista[0].destinatario), ids, correo, `${motivo}:${[...ids].sort().join(",")}:${n}`, recordatorio, sumar);
    if (recordatorio && (resultado === "enviado" || resultado === "ya-enviado")) {
      for (const s of lista) {
        await db.from("entregas_solicitudes").update({ recordatorios: s.recordatorios + 1, ultimo_recordatorio_el: new Date().toISOString() }).eq("id", s.id);
        await db.rpc("entregas_anotar", { p_solicitud: s.id, p_accion: "recordatorio", p_detalle: { numero: s.recordatorios + 1 }, p_actor: "sistema" });
      }
    }
  }
}

/** 5. Pasó el día de entrega sin respuesta: «Sin confirmación» y aviso a Compras (el mismo día todavía puede responder). */
async function vencer(db: Db, config: ConfigEntregas, hoy: string, sumar: (k: string, n?: number) => void) {
  const sinRespuesta = (await leerSolicitudes(db, ["notificacion_enviada"])).filter((s) => s.fecha_entrega < hoy);
  if (!sinRespuesta.length) return;
  const lineas = await leerLineas(db, sinRespuesta.map((s) => s.id));
  for (const s of sinRespuesta) {
    const { data } = await db.from("entregas_solicitudes").update({ estado: "sin_confirmacion" }).eq("id", s.id).eq("estado", "notificacion_enviada").select("id");
    if (!data?.length) continue;
    sumar("a_sin_confirmacion");
    if (!config.avisar_compras_sin_respuesta || !config.correos_compras.length) continue;
    const propias = lineas.get(s.id) ?? [];
    const oc = numeroOcs(propias).join(", ");
    await notificarCorreo(db, config, {
      solicitudId: s.id, tipo: "sin_respuesta", para: config.correos_compras, clave: `sin_respuesta:${s.id}`,
      asunto: `Sin confirmación del proveedor | ${s.nombre_proveedor} | OC ${oc}`,
      html: (aviso) => correoInterno("ENTREGA SIN CONFIRMACIÓN DEL PROVEEDOR",
        [`El proveedor no respondió la solicitud de confirmación${s.recordatorios ? ` ni ${s.recordatorios === 1 ? "el recordatorio" : `los ${s.recordatorios} recordatorios`}` : ""} y ya pasó la fecha programada.`],
        [["Proveedor", s.nombre_proveedor], ["Orden de compra", oc], ["Fecha programada", formatDateLong(s.fecha_entrega)], ["Destinatario", s.destinatario]],
        propias, { texto: "Ver la solicitud", href: `${urlApp()}${RUTA_ENTREGAS}/solicitud?id=${s.id}` }, aviso),
    });
  }
}
