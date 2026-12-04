import Link from "next/link";
import { ArrowLeft, CalendarDays } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import { DecidirReprogramacion, ReenviarSolicitud } from "@/components/entregas/AccionesPanel";
import ChipEstadoEntrega from "@/components/entregas/ChipEstado";
import { tienePermiso } from "@/lib/auth/acceso";
import { hoyColombia, parametro, type ParametrosUrl } from "@/lib/consulta";
import { leerLineas, normalizarSolicitud } from "@/lib/entregas/datos";
import { COLUMNAS_SOLICITUD, ESTADO_TEXTO, RUTA_ENTREGAS, TITULO_ENTREGAS, fechaVigente, type EstadoSolicitud, type Solicitud } from "@/lib/entregas/types";
import { formatDateLong, formatDateTime, formatNumber } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: `Solicitud · ${TITULO_ENTREGAS} | Logística Firplak` };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LINEA_TEXTO = { pendiente: "Pendiente", parcial: "Parcial", completada: "Recibida", cancelada: "Cancelada", cambiada: "Fecha cambiada en SAP" } as const;
const NOTIF_TEXTO: Record<string, string> = { solicitud: "Solicitud", recordatorio: "Recordatorio", aviso_compras: "Aviso a Compras", aviso_almacen: "Aviso a Almacén MP", evento: "Evento de calendario", teams: "Teams", sin_respuesta: "Sin respuesta (Compras)" };
const ACCION_TEXTO: Record<string, string> = {
  creada: "Solicitud creada", cambio_estado: "Cambio de estado", respuesta: "Respuesta del proveedor", conciliacion_sap: "Revisión contra SAP",
  recordatorio: "Recordatorio enviado", reenvio_manual: "Reenvío manual", evento_creado: "Evento creado", evento_actualizado: "Evento actualizado", error_creacion: "Error al crear",
};
const estadoTexto = (e: string | null) => (e && e in ESTADO_TEXTO ? ESTADO_TEXTO[e as EstadoSolicitud] : e ?? "—");

type Notificacion = { id: number; tipo: string; canal: string; destinatario: string; destinatario_real: string | null; estado: string; intentos: number; error: string | null; creado_el: string; enviado_el: string | null };
type Historial = { id: number; accion: string; estado_anterior: string | null; estado_nuevo: string | null; detalle: Record<string, unknown> | null; actor: string; fecha: string };

export default async function SolicitudPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const id = parametro(await searchParams, "id");
  const volver = <Link className="billing-secondary-button" href={RUTA_ENTREGAS}><ArrowLeft size={16} aria-hidden="true" /> Volver a las solicitudes</Link>;
  if (!UUID.test(id)) return <EstadoVacio titulo="Solicitud no encontrada" texto="El enlace no es válido." accion={volver} />;

  const db = await createClient();
  const { data } = await db.from("entregas_solicitudes").select(COLUMNAS_SOLICITUD).eq("id", id).maybeSingle();
  if (!data) return <EstadoVacio titulo="Solicitud no encontrada" texto="No existe o no tienes permiso para verla." accion={volver} />;
  const s = normalizarSolicitud(data as Solicitud);
  const [lineas, notifs, historial, puedeAprobar] = await Promise.all([
    leerLineas(db, [id]).then((m) => m.get(id) ?? []),
    db.from("entregas_notificaciones").select("id, tipo, canal, destinatario, destinatario_real, estado, intentos, error, creado_el, enviado_el").eq("solicitud_id", id).order("creado_el", { ascending: false }).then((r) => (r.data ?? []) as Notificacion[]),
    db.from("entregas_historial").select("id, accion, estado_anterior, estado_nuevo, detalle, actor, fecha").eq("solicitud_id", id).order("fecha", { ascending: false }).then((r) => (r.data ?? []) as Historial[]),
    tienePermiso("entregas.aprobar"),
  ]);
  const reenviable = ["notificacion_enviada", "error_notificacion", "pendiente_notificacion", "sin_confirmacion"].includes(s.estado) && s.fecha_entrega > hoyColombia();

  const datos: [string, React.ReactNode][] = [
    ["Proveedor", `${s.nombre_proveedor} (${s.codigo_proveedor})`],
    ["Destinatario", s.destinatario],
    ["Fecha programada", `${formatDateLong(s.fecha_entrega)}${s.fecha_estimada ? " (estimada)" : ""}`],
    ["Fecha vigente", formatDateLong(fechaVigente(s))],
    ["Día de aviso", formatDateLong(s.fecha_notificacion)],
    ["Enviada", s.enviado_el ? formatDateTime(s.enviado_el) : "—"],
    ["Recordatorios", formatNumber(s.recordatorios)],
    ["Enlace vence", s.token_expira ? formatDateTime(s.token_expira) : "—"],
    ["Respuesta", s.respuesta === "confirma" ? "Confirma la entrega" : s.respuesta === "reprograma" ? "Pide reprogramar" : "Sin respuesta"],
    ...(s.respondido_el ? ([["Respondida", formatDateTime(s.respondido_el)]] as [string, string][]) : []),
    ...(s.hora_estimada ? ([["Hora estimada", s.hora_estimada]] as [string, string][]) : []),
    ...(s.nueva_fecha_propuesta ? ([["Nueva fecha propuesta", `${formatDateLong(s.nueva_fecha_propuesta)} (${s.diferencia_dias ?? 0} días)`]] as [string, string][]) : []),
    ...(s.motivo_reprogramacion ? ([["Motivo", s.motivo_reprogramacion]] as [string, string][]) : []),
    ...(s.observaciones ? ([["Observaciones", s.observaciones]] as [string, string][]) : []),
    ...(s.decidido_por ? ([["Decisión de Compras", `${s.decidido_por} · ${s.decidido_el ? formatDateTime(s.decidido_el) : ""}${s.comentario_decision ? ` · ${s.comentario_decision}` : ""}`]] as [string, string][]) : []),
    ...(s.evento_link ? ([["Evento", <a key="ev" href={s.evento_link} target="_blank" rel="noreferrer"><CalendarDays size={14} aria-hidden="true" /> Abrir en Outlook</a>]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ENTREGAS <span>·</span> SOLICITUD</span>
          <h1>{s.nombre_proveedor}</h1>
          <p><ChipEstadoEntrega estado={s.estado} /> Entrega {formatDateLong(fechaVigente(s))}</p>
        </div>
        <div className="billing-heading-actions">{volver}</div>
      </header>

      {(puedeAprobar && (s.estado === "reprogramacion_solicitada" || reenviable)) && (
        <section className="billing-panel" aria-labelledby="titulo-acciones">
          <div className="billing-panel-heading"><div><span className="billing-panel-kicker">ACCIONES</span><h2 id="titulo-acciones">{s.estado === "reprogramacion_solicitada" ? "Decidir la reprogramación" : "Solicitud sin respuesta"}</h2></div></div>
          {s.estado === "reprogramacion_solicitada" ? <DecidirReprogramacion id={s.id} /> : <ReenviarSolicitud id={s.id} />}
        </section>
      )}

      <section className="billing-panel" aria-labelledby="titulo-datos">
        <div className="billing-panel-heading"><div><span className="billing-panel-kicker">DETALLE</span><h2 id="titulo-datos">Datos de la solicitud</h2></div></div>
        <dl className="vab-datos entregas-datos">
          {datos.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-lineas">
        <div className="billing-table-heading"><div><h2 id="titulo-lineas">{formatNumber(lineas.length)} líneas de orden de compra</h2><p>Recibido y pendiente según la última revisión contra SAP.</p></div></div>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Líneas de la solicitud, desplazable horizontalmente">
          <table className="billing-data-table modulo-tabla vab-tabla">
            <thead><tr><th scope="col">OC</th><th scope="col">Línea</th><th scope="col">Artículo</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Recibido</th><th scope="col" className="num">Pendiente</th><th scope="col">Unidad</th><th scope="col">Estado</th></tr></thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={`${l.doc_entry}-${l.line_num}`}>
                  <td>{l.numero_oc}</td>
                  <td>{l.numero_linea}</td>
                  <td className="vab-celda-texto">{l.codigo_articulo}<small>{l.descripcion}</small></td>
                  <td className="num">{formatNumber(l.cantidad)}</td>
                  <td className="num">{formatNumber(l.recibido)}</td>
                  <td className="num">{formatNumber(l.pendiente)}</td>
                  <td>{l.unidad ?? "—"}</td>
                  <td>{LINEA_TEXTO[l.estado_linea]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-notif">
        <div className="billing-table-heading"><div><h2 id="titulo-notif">Notificaciones</h2><p>Correos y eventos de esta solicitud. En modo de pruebas se indica a quién iba dirigido.</p></div></div>
        {notifs.length === 0 ? <p className="modulo-nota">Sin notificaciones todavía.</p> : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Notificaciones, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla vab-tabla">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col">Destinatario</th><th scope="col">Estado</th><th scope="col">Detalle</th></tr></thead>
              <tbody>
                {notifs.map((n) => (
                  <tr key={n.id}>
                    <td>{formatDateTime(n.enviado_el ?? n.creado_el)}</td>
                    <td>{NOTIF_TEXTO[n.tipo] ?? n.tipo}</td>
                    <td className="vab-celda-correo">{n.destinatario}{n.destinatario_real ? <small>Prueba · real: {n.destinatario_real}</small> : null}</td>
                    <td>{n.estado === "enviado" ? "Enviado" : n.estado === "error" ? "Error" : n.estado === "omitido" ? "Omitido" : "Pendiente"}{n.intentos > 1 ? <small>{n.intentos} intentos</small> : null}</td>
                    <td className="vab-celda-texto">{n.error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="billing-panel" aria-labelledby="titulo-historial">
        <div className="billing-panel-heading"><div><span className="billing-panel-kicker">AUDITORÍA</span><h2 id="titulo-historial">Historial</h2></div></div>
        <ol className="entregas-historial">
          {historial.map((h) => (
            <li key={h.id}>
              <strong>{ACCION_TEXTO[h.accion] ?? h.accion}</strong>
              {h.estado_nuevo && h.estado_anterior !== h.estado_nuevo ? <span>{h.estado_anterior ? `${estadoTexto(h.estado_anterior)} → ` : ""}{estadoTexto(h.estado_nuevo)}</span> : null}
              {typeof h.detalle?.motivo === "string" ? <span>{h.detalle.motivo}</span> : null}
              <small>{formatDateTime(h.fecha)} · {h.actor}</small>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
