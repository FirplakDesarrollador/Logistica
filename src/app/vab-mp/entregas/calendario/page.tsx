import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ChipEstadoEntrega from "@/components/entregas/ChipEstado";
import { construirQuery, esFechaIso, hoyColombia, parametro, parametroDe, sumarDias, type ParametrosUrl } from "@/lib/consulta";
import { leerLineas, leerSolicitudes } from "@/lib/entregas/datos";
import { festivosColombia } from "@/lib/entregas/fechas";
import { RUTA_ENTREGAS, TITULO_ENTREGAS, fechaVigente, type Solicitud } from "@/lib/entregas/types";
import { formatDateLong } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: `Calendario · ${TITULO_ENTREGAS} | Logística Firplak` };

const VISTAS = ["dia", "semana", "mes"] as const;
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const RUTA = `${RUTA_ENTREGAS}/calendario`;

/** Lunes de la semana de la fecha (ISO). */
function lunes(fecha: string) {
  const dia = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  return sumarDias(fecha, -((dia + 6) % 7));
}

const mesTexto = (fecha: string) => new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${fecha}T00:00:00Z`));

export default async function CalendarioPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const vista = parametroDe(params, "vista", VISTAS, "semana");
  const hoy = hoyColombia();
  const fecha = esFechaIso(parametro(params, "fecha")) ? parametro(params, "fecha") : hoy;

  let desde: string, hasta: string, anterior: string, siguiente: string, titulo: string;
  if (vista === "dia") {
    desde = hasta = fecha; anterior = sumarDias(fecha, -1); siguiente = sumarDias(fecha, 1); titulo = formatDateLong(fecha);
  } else if (vista === "semana") {
    desde = lunes(fecha); hasta = sumarDias(desde, 6); anterior = sumarDias(desde, -7); siguiente = sumarDias(desde, 7);
    titulo = `${formatDateLong(desde)} – ${formatDateLong(hasta)}`;
  } else {
    const primero = `${fecha.slice(0, 7)}-01`;
    const proximo = new Date(`${primero}T00:00:00Z`); proximo.setUTCMonth(proximo.getUTCMonth() + 1);
    const ultimo = sumarDias(proximo.toISOString().slice(0, 10), -1);
    desde = lunes(primero); hasta = sumarDias(lunes(ultimo), 6);
    const previo = new Date(`${primero}T00:00:00Z`); previo.setUTCMonth(previo.getUTCMonth() - 1);
    anterior = previo.toISOString().slice(0, 10); siguiente = proximo.toISOString().slice(0, 10); titulo = mesTexto(primero);
  }

  const db = await createClient();
  const solicitudes = (await leerSolicitudes(db)).filter((s) => s.estado !== "cancelada" && fechaVigente(s) >= desde && fechaVigente(s) <= hasta);
  const lineas = await leerLineas(db, solicitudes.map((s) => s.id));
  const porDia = new Map<string, Solicitud[]>();
  for (const s of solicitudes.sort((a, b) => (a.hora_estimada ?? "99").localeCompare(b.hora_estimada ?? "99") || a.nombre_proveedor.localeCompare(b.nombre_proveedor, "es"))) {
    porDia.set(fechaVigente(s), [...(porDia.get(fechaVigente(s)) ?? []), s]);
  }
  const festivos = new Set([...festivosColombia(Number(desde.slice(0, 4))), ...festivosColombia(Number(hasta.slice(0, 4)))]);
  const dias: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) dias.push(d);
  const href = (v: string, f: string) => `${RUTA}${construirQuery({ vista: v, fecha: f })}`;

  const Tarjeta = ({ s, detalle }: { s: Solicitud; detalle: boolean }) => {
    const ocs = [...new Set((lineas.get(s.id) ?? []).map((l) => l.numero_oc))].join(", ");
    return (
      <Link className="entregas-cal-item" href={`${RUTA_ENTREGAS}/solicitud?id=${s.id}`}>
        <strong>{s.hora_estimada ? `${s.hora_estimada} · ` : ""}{s.nombre_proveedor}</strong>
        {detalle ? <span>OC {ocs}</span> : null}
        <ChipEstadoEntrega estado={s.estado} />
      </Link>
    );
  };

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ENTREGAS <span>·</span> CALENDARIO</span>
          <h1>Calendario de entregas</h1>
          <p>Entregas por fecha vigente: la confirmada o aprobada si existe; si no, la programada en la orden de compra.</p>
        </div>
      </header>

      <section className="billing-panel" aria-labelledby="titulo-calendario">
        <div className="entregas-cal-barra">
          <div className="entregas-cal-nav">
            <Link className="billing-secondary-button small" href={href(vista, anterior)} aria-label="Periodo anterior"><ChevronLeft size={16} aria-hidden="true" /></Link>
            <Link className="billing-secondary-button small" href={href(vista, hoy)}>Hoy</Link>
            <Link className="billing-secondary-button small" href={href(vista, siguiente)} aria-label="Periodo siguiente"><ChevronRight size={16} aria-hidden="true" /></Link>
            <h2 id="titulo-calendario">{titulo}</h2>
          </div>
          <nav className="entregas-cal-vistas" aria-label="Vista del calendario">
            {VISTAS.map((v) => <Link key={v} href={href(v, fecha)} className={v === vista ? "activa" : ""} aria-current={v === vista ? "page" : undefined}>{v === "dia" ? "Día" : v === "semana" ? "Semana" : "Mes"}</Link>)}
          </nav>
        </div>

        {vista === "dia" ? (
          <div className="entregas-cal-dia">
            {(porDia.get(fecha) ?? []).length ? (porDia.get(fecha) ?? []).map((s) => <Tarjeta key={s.id} s={s} detalle />) : <p className="modulo-nota">No hay entregas para este día.</p>}
          </div>
        ) : (
          <div className={`entregas-cal-grilla ${vista}`} role="table" aria-label={`Entregas: ${titulo}`}>
            <div className="entregas-cal-cabecera" role="row">{DIAS.map((d) => <span key={d} role="columnheader">{d}</span>)}</div>
            <div className="entregas-cal-celdas">
              {dias.map((d) => {
                const lista = porDia.get(d) ?? [];
                const fuera = vista === "mes" && d.slice(0, 7) !== fecha.slice(0, 7);
                return (
                  <div key={d} role="cell" className={`entregas-cal-celda${d === hoy ? " hoy" : ""}${fuera ? " fuera" : ""}${festivos.has(d) ? " festivo" : ""}`}>
                    <Link className="entregas-cal-numero" href={href("dia", d)} aria-label={`Ver el ${formatDateLong(d)}`}>{Number(d.slice(8))}</Link>
                    {(vista === "mes" ? lista.slice(0, 3) : lista).map((s) => <Tarjeta key={s.id} s={s} detalle={vista === "semana"} />)}
                    {vista === "mes" && lista.length > 3 ? <Link className="entregas-cal-mas" href={href("dia", d)}>+{lista.length - 3} más</Link> : null}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
