import Link from "next/link";
import { CircleCheck, Target, TriangleAlert } from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import { construirQuery, esFechaIso, parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatDateLong, formatNumber, formatPercent } from "@/lib/format";
import { calcularCumplimiento, cargarVisor, mesDe } from "@/lib/vab-mp/datos";
import { RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

export const metadata = { title: `Cumplimiento · ${TITULO_MODULO} | Logística Firplak` };

const porcentaje = (valor: number | null) => (valor === null ? "—" : formatPercent(valor));

export default async function CumplimientoPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const { hoy } = await cargarVisor();
  const mes = mesDe(hoy);
  let desde = esFechaIso(parametro(params, "desde")) ? parametro(params, "desde") : mes.desde;
  let hasta = esFechaIso(parametro(params, "hasta")) ? parametro(params, "hasta") : mes.hasta;
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  const buscar = parametro(params, "q").trim().toLowerCase().slice(0, 60);

  const c = await calcularCumplimiento(desde, hasta);
  const proveedores = buscar ? c.proveedores.filter((p) => p.nombre.toLowerCase().includes(buscar) || p.codigo.toLowerCase().includes(buscar)) : c.proveedores;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar proveedor", placeholder: "Nombre o código del proveedor" },
    { tipo: "fecha", nombre: "desde", etiqueta: "Entrega desde" },
    { tipo: "fecha", nombre: "hasta", etiqueta: "Entrega hasta" },
  ];
  const valores = { q: buscar, desde, hasta };
  const t = c.total;

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> CUMPLIMIENTO</span>
          <h1>Cumplimiento de proveedores</h1>
          <p>Líneas de OC con fecha de entrega entre el {formatDateLong(desde)} y el {formatDateLong(hasta)}, incluidas las que ya no están en el visor. Dos medidas: solo con lo que dice SAP y con los estados ajustados a mano por el área.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-metrics-grid" aria-label="Cumplimiento del periodo">
        <MetricCard icon={Target} label="Cumplimiento con ajustes" value={porcentaje(t.ajustado.porcentaje)} detail={`${formatNumber(t.ajustado.cumple)} cumplidas de ${formatNumber(t.ajustado.cumple + t.ajustado.incumple)} medidas`} />
        <MetricCard icon={CircleCheck} label="Cumplimiento según SAP" value={porcentaje(t.sap.porcentaje)} detail={`${formatNumber(t.sap.cumple)} cumplidas de ${formatNumber(t.sap.cumple + t.sap.incumple)} medidas`} />
        <MetricCard icon={TriangleAlert} label="Incumplidas o atrasadas" value={formatNumber(t.ajustado.incumple)} detail={`${formatNumber(t.lineas)} líneas en el periodo · ${formatNumber(t.editadas)} con estado manual`} />
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-cumplimiento">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-cumplimiento">{formatNumber(proveedores.length)} proveedores</h2>
            <p>Primero los que tienen más incumplimientos. Selecciona un proveedor para ver sus líneas en el visor.</p>
          </div>
        </div>
        {proveedores.length === 0 ? (
          <EstadoVacio titulo="No hay líneas en este periodo" texto="Cambia el rango de fechas de entrega o la búsqueda." accion={<Link className="billing-secondary-button" href={`${RUTA}/cumplimiento`}>Ver el mes actual</Link>} />
        ) : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Cumplimiento por proveedor, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla vab-tabla">
              <thead>
                <tr>
                  <th scope="col">Proveedor</th>
                  <th scope="col" className="num">Líneas</th>
                  <th scope="col" className="num">Cumplidas</th>
                  <th scope="col" className="num">Incumplidas o atrasadas</th>
                  <th scope="col" className="num">% según SAP</th>
                  <th scope="col" className="num">% con ajustes</th>
                  <th scope="col" className="num">Estado manual</th>
                </tr>
              </thead>
              <tbody>
                {proveedores.map((p) => (
                  <tr key={p.codigo}>
                    <td className="vab-celda-texto">
                      <Link className="modulo-orden-link" href={`${RUTA}/visor${construirQuery({ proveedor: p.codigo, desde, hasta })}`}>{p.nombre}</Link>
                      <small>{p.codigo}</small>
                    </td>
                    <td className="num">{formatNumber(p.lineas)}</td>
                    <td className="num">{formatNumber(p.ajustado.cumple)}</td>
                    <td className="num">{formatNumber(p.ajustado.incumple)}</td>
                    <td className="num">{porcentaje(p.sap.porcentaje)}</td>
                    <td className="num"><strong>{porcentaje(p.ajustado.porcentaje)}</strong></td>
                    <td className="num">{p.editadas ? formatNumber(p.editadas) : <span className="modulo-sin-marca">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="modulo-nota">Cumplimiento = cumplidas ÷ (cumplidas + incumplidas + atrasadas). Una línea abierta con la fecha de entrega vencida cuenta como incumplida. No cuentan las pendientes a tiempo, las cerradas por acuerdo ni las que están por revisar. «—» = el proveedor no tiene líneas medidas en el periodo.</p>
    </>
  );
}
