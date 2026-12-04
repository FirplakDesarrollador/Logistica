import Link from "next/link";
import { CalendarClock, CircleCheck, Hourglass, MailCheck, PackageCheck, TriangleAlert } from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import ChipEstadoEntrega from "@/components/entregas/ChipEstado";
import { construirQuery, esFechaIso, paginar, parametro, parametroDe, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { leerConfig, leerLineas, leerSolicitudes } from "@/lib/entregas/datos";
import { ESTADOS_SOLICITUD, ESTADO_TEXTO, RUTA_ENTREGAS, TITULO_ENTREGAS, fechaVigente, type EstadoSolicitud } from "@/lib/entregas/types";
import { formatDateLong, formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: `${TITULO_ENTREGAS} | Logística Firplak` };

const TODOS = ["", ...ESTADOS_SOLICITUD] as const;

export default async function EntregasPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const oc = parametro(params, "oc").replace(/\D/g, "").slice(0, 12);
  const estado = parametroDe(params, "estado", TODOS, "");
  const desde = esFechaIso(parametro(params, "desde")) ? parametro(params, "desde") : "";
  const hasta = esFechaIso(parametro(params, "hasta")) ? parametro(params, "hasta") : "";

  const db = await createClient();
  const [todas, config] = await Promise.all([leerSolicitudes(db), leerConfig(db)]);

  let idsOc: Set<string> | null = null;
  if (oc) {
    const { data } = await db.from("entregas_solicitud_lineas").select("solicitud_id").eq("numero_oc", Number(oc));
    idsOc = new Set((data ?? []).map((f) => f.solicitud_id as string));
  }
  const texto = textoComparable(q);
  const periodo = todas.filter((s) => (!desde || fechaVigente(s) >= desde) && (!hasta || fechaVigente(s) <= hasta));
  const lista = periodo
    .filter((s) => !estado || s.estado === estado)
    .filter((s) => !texto || textoComparable(`${s.nombre_proveedor} ${s.codigo_proveedor} ${s.destinatario}`).includes(texto))
    .filter((s) => !idsOc || idsOc.has(s.id))
    .sort((a, b) => fechaVigente(a).localeCompare(fechaVigente(b)) || a.nombre_proveedor.localeCompare(b.nombre_proveedor, "es"));

  const cuenta = (...e: EstadoSolicitud[]) => periodo.filter((s) => e.includes(s.estado)).length;
  const enviadas = periodo.filter((s) => s.enviado_el).length;
  const respondidas = periodo.filter((s) => s.respuesta).length;
  const confirmadas = periodo.filter((s) => s.respuesta === "confirma").length;

  const pagina = paginar(lista, Number(parametro(params, "pagina") || 1), 25);
  const lineas = await leerLineas(db, pagina.filas.map((s) => s.id));
  const valores = { q, oc, estado, desde, hasta };
  const href = (p: number) => `${RUTA_ENTREGAS}${construirQuery({ ...valores, pagina: p > 1 ? p : undefined })}`;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Proveedor", placeholder: "Nombre, código o correo" },
    { tipo: "busqueda", nombre: "oc", etiqueta: "Orden de compra", placeholder: "Número de OC" },
    { tipo: "select", nombre: "estado", etiqueta: "Estado", todas: "Todos", opciones: ESTADOS_SOLICITUD.map((e) => ({ valor: e, etiqueta: ESTADO_TEXTO[e] })) },
    { tipo: "fecha", nombre: "desde", etiqueta: "Entrega desde" },
    { tipo: "fecha", nombre: "hasta", etiqueta: "Entrega hasta" },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> ENTREGAS</span>
          <h1>{TITULO_ENTREGAS}</h1>
          <p>Solicitudes de confirmación enviadas a los proveedores antes de la fecha de entrega de cada orden de compra, sus respuestas y lo recibido en SAP. SAP no se modifica.</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA_ENTREGAS}/calendario`}><CalendarClock size={16} aria-hidden="true" /> Calendario</Link>
        </div>
      </header>

      {(!config.correos_activos || config.modo_pruebas) && (
        <p className="form-aviso info entregas-aviso-modo" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{!config.correos_activos ? "Los correos están apagados: el motor revisa SAP pero no envía solicitudes." : `Modo de pruebas: los correos solo llegan a ${config.correos_prueba.join(", ")}.`}</span>
        </p>
      )}

      <section className="billing-metrics-grid" aria-label="Indicadores de las solicitudes del periodo filtrado">
        <MetricCard icon={MailCheck} label="Solicitudes enviadas" value={formatNumber(enviadas)} detail={`${formatNumber(cuenta("notificacion_enviada"))} esperando respuesta · ${formatNumber(cuenta("error_notificacion"))} con error`} />
        <MetricCard icon={CircleCheck} label="Tasa de respuesta" value={enviadas ? formatPercent(respondidas / enviadas) : "—"} detail={`${formatNumber(confirmadas)} confirmadas · ${formatNumber(respondidas - confirmadas)} pidieron reprogramar`} />
        <MetricCard icon={Hourglass} label="Reprogramaciones por aprobar" value={formatNumber(cuenta("reprogramacion_solicitada"))} detail="Esperan decisión de Compras" />
        <MetricCard icon={TriangleAlert} label="Sin confirmación o vencidas" value={formatNumber(cuenta("sin_confirmacion", "entrega_vencida"))} detail={`${formatNumber(cuenta("sin_confirmacion"))} sin respuesta · ${formatNumber(cuenta("entrega_vencida"))} confirmadas sin recibir`} />
        <MetricCard icon={PackageCheck} label="Recibidas en SAP" value={formatNumber(cuenta("entrega_completada"))} detail={`${formatNumber(cuenta("entrega_parcial"))} con recepción parcial`} />
      </section>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-solicitudes">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-solicitudes">{formatNumber(lista.length)} solicitudes</h2>
            <p>Una solicitud agrupa las líneas de un proveedor con la misma fecha de entrega. Orden: fecha de entrega vigente.</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo={todas.length ? "No hay solicitudes con estos filtros" : "Todavía no hay solicitudes"} texto={todas.length ? "Cambia o quita los filtros." : "Se crean cuando el motor encuentra órdenes cuyo día de aviso ya llegó."} accion={todas.length ? <Link className="billing-secondary-button" href={RUTA_ENTREGAS}>Quitar filtros</Link> : undefined} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Solicitudes de confirmación, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla vab-tabla">
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col">OC</th>
                    <th scope="col">Entrega</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Enviada</th>
                    <th scope="col">Respuesta</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((s) => {
                    const propias = lineas.get(s.id) ?? [];
                    return (
                      <tr key={s.id}>
                        <td className="vab-celda-texto">
                          <Link className="modulo-orden-link" href={`${RUTA_ENTREGAS}/solicitud?id=${s.id}`}>{s.nombre_proveedor}</Link>
                          <small>{s.codigo_proveedor} · {formatNumber(propias.length)} líneas</small>
                        </td>
                        <td>{[...new Set(propias.map((l) => l.numero_oc))].join(", ") || "—"}</td>
                        <td>
                          {formatDateLong(fechaVigente(s))}
                          {s.fecha_confirmada && s.fecha_confirmada !== s.fecha_entrega ? <small>Programada: {formatDateLong(s.fecha_entrega)}</small> : null}
                          {s.fecha_estimada ? <small>Estimada</small> : null}
                        </td>
                        <td><ChipEstadoEntrega estado={s.estado} /></td>
                        <td>{s.enviado_el ? formatDateTime(s.enviado_el) : "—"}{s.recordatorios ? <small>{s.recordatorios} recordatorio{s.recordatorios > 1 ? "s" : ""}</small> : null}</td>
                        <td>
                          {s.respuesta === "confirma" ? `Confirma${s.hora_estimada ? ` · ${s.hora_estimada}` : ""}` : s.respuesta === "reprograma" ? `Propone ${s.nueva_fecha_propuesta ? formatDateLong(s.nueva_fecha_propuesta) : "—"}` : "—"}
                          {s.respondido_el ? <small>{formatDateTime(s.respondido_el)}</small> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total} tamano={pagina.tamano} hrefAnterior={href(pagina.pagina - 1)} hrefSiguiente={href(pagina.pagina + 1)} unidad="solicitudes" />
          </>
        )}
      </section>
    </>
  );
}
