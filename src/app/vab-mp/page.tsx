import Link from "next/link";
import { CalendarClock, CircleCheck, Hourglass, ListChecks, PencilLine, Target, TriangleAlert } from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import GraficoBarras from "@/components/graficos/GraficoBarras";
import { construirQuery } from "@/lib/consulta";
import { formatDateTime, formatMonthYear, formatNumber, formatPercent } from "@/lib/format";
import { calcularCumplimiento, cargarVisor, conteoPorEstado, mesDe } from "@/lib/vab-mp/datos";
import { leerEstadosManuales } from "@/lib/vab-mp/ediciones";
import { ESTADOS, RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

export const metadata = { title: `${TITULO_MODULO} | Logística Firplak` };

const porcentaje = (valor: number | null) => (valor === null ? "—" : formatPercent(valor));

export default async function ResumenVabMp() {
  const visor = await cargarVisor();
  const mes = mesDe(visor.hoy);
  const cumplimiento = await calcularCumplimiento(mes.desde, mes.hasta, await leerEstadosManuales());
  const conteo = conteoPorEstado(visor.lineas);
  const abiertas = visor.lineas.filter((l) => l.lineStatus === "Abierta");
  const atrasadas = conteo["ATRASADA TOTAL"] + conteo["ATRASADA PARCIAL"];
  const pendientes = conteo["PENDIENTE TOTAL"] + conteo["PENDIENTE PARCIAL"];
  const editadas = visor.lineas.filter((l) => l.manual).length;
  const proveedoresConAtraso = new Map<string, number>();
  for (const l of visor.lineas) if (l.estado === "ATRASADA TOTAL" || l.estado === "ATRASADA PARCIAL") proveedoresConAtraso.set(l.proveedorNombre, (proveedoresConAtraso.get(l.proveedorNombre) ?? 0) + 1);
  const topAtraso = [...proveedoresConAtraso].map(([etiqueta, valor]) => ({ etiqueta, valor })).sort((a, b) => b.valor - a.valor);
  const t = cumplimiento.total;

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> RESUMEN</span>
          <h1>Visor de Abastecimiento de MP</h1>
          <p>Órdenes de compra de materia prima (sin proveedores extranjeros), con entrega en {Number(visor.hoy.slice(0, 4)) - 1} y {visor.hoy.slice(0, 4)}. Información de SAP actualizada {visor.cargadoEn ? `el ${formatDateTime(visor.cargadoEn)}` : "cada día a las 11:30"}.</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA}/cumplimiento`}><Target size={16} aria-hidden="true" /> Cumplimiento</Link>
          <Link className="billing-primary-button" href={`${RUTA}/visor`}><ListChecks size={16} aria-hidden="true" /> Abrir visor</Link>
        </div>
      </header>

      <section className="billing-metrics-grid" aria-label="Indicadores principales">
        <MetricCard icon={Hourglass} label="Líneas abiertas" value={formatNumber(abiertas.length)} detail={`${formatNumber(pendientes)} a tiempo · ${formatNumber(atrasadas)} atrasadas`} />
        <MetricCard icon={TriangleAlert} label="Atrasadas hoy" value={formatNumber(atrasadas)} detail={`${formatNumber(conteo["ATRASADA TOTAL"])} sin nada recibido · ${formatNumber(conteo["ATRASADA PARCIAL"])} con entrega parcial`} />
        <MetricCard icon={CircleCheck} label={`Cumplimiento ${formatMonthYear(mes.desde)}`} value={porcentaje(t.ajustado.porcentaje)} detail={`Con ajustes manuales · según SAP: ${porcentaje(t.sap.porcentaje)} (${formatNumber(t.sap.cumple)} de ${formatNumber(t.sap.cumple + t.sap.incumple)})`} />
        <MetricCard icon={PencilLine} label="Líneas con estado manual" value={formatNumber(editadas)} detail="Fijadas a mano por el área, con motivo" />
      </section>

      <div className="modulo-graficos">
        <section className="billing-panel">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">ESTADOS</span>
              <h2>Líneas de OC por estado</h2>
            </div>
            <span className="billing-period-caption">{formatNumber(visor.lineas.length)} líneas</span>
          </div>
          <GraficoBarras datos={ESTADOS.map((e) => ({ etiqueta: e, valor: conteo[e] })).filter((d) => d.valor > 0)} unidad="Líneas" encabezadoCategoria="Estado" />
          <p className="modulo-nota">Incluye los estados fijados a mano. <Link href={`${RUTA}/visor`}>Ver en el visor</Link>.</p>
        </section>

        <section className="billing-panel">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">ATENCIÓN</span>
              <h2>Proveedores con líneas atrasadas</h2>
            </div>
            <span className="billing-period-caption">{formatNumber(topAtraso.length)} proveedores</span>
          </div>
          {topAtraso.length ? (
            <GraficoBarras datos={topAtraso} maxBarras={8} unidad="Líneas atrasadas" encabezadoCategoria="Proveedor" />
          ) : (
            <p className="modulo-nota">No hay líneas atrasadas hoy.</p>
          )}
          <p className="modulo-nota"><Link href={`${RUTA}/visor${construirQuery({ linea: "abiertas" })}`}>Ver las líneas abiertas</Link>.</p>
        </section>
      </div>

      <section className="billing-panel">
        <div className="billing-panel-heading">
          <div>
            <span className="billing-panel-kicker">CUMPLIMIENTO · {formatMonthYear(mes.desde).toUpperCase()}</span>
            <h2>Proveedores con más incumplimientos del mes</h2>
          </div>
          <Link className="billing-secondary-button small" href={`${RUTA}/cumplimiento`}><CalendarClock size={15} aria-hidden="true" /> Cambiar periodo</Link>
        </div>
        {cumplimiento.proveedores.some((p) => p.ajustado.incumple > 0) ? (
          <GraficoBarras datos={cumplimiento.proveedores.filter((p) => p.ajustado.incumple > 0).map((p) => ({ etiqueta: p.nombre, valor: p.ajustado.incumple }))} maxBarras={8} unidad="Líneas incumplidas o atrasadas" encabezadoCategoria="Proveedor" />
        ) : (
          <p className="modulo-nota">Ningún proveedor tiene incumplimientos en el mes.</p>
        )}
        <p className="modulo-nota">Cumplimiento = cumplidas ÷ (cumplidas + incumplidas + atrasadas), por fecha de entrega de la línea. No cuentan las pendientes a tiempo, las cerradas por acuerdo ni las que están por revisar.</p>
      </section>
    </>
  );
}
