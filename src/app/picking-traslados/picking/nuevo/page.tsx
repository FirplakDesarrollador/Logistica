import Link from "next/link";
import { ArrowLeft, Boxes, Dumbbell, Info, TriangleAlert } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import { MetricCard } from "@/components/MetricCard";
import GenerarPicking from "@/components/picking-traslados/GenerarPicking";
import TablaPicking from "@/components/picking-traslados/TablaPicking";
import { SinAcceso } from "@/components/ModuloShell";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { formatNumber } from "@/lib/format";
import type { ParametrosUrl } from "@/lib/consulta";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { aLineasPicking, consolidarPorPasillo } from "@/lib/picking-traslados/consolidar";
import { leerCatalogo, leerUbicaciones, lineasEnPickingActivo } from "@/lib/picking-traslados/datos";
import { solicitudesAbiertas } from "@/lib/picking-traslados/sap";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

// Las acciones de esta página escriben en SAP; con conexiones lentas pueden tardar varios minutos.
export const maxDuration = 300;

export const metadata = { title: `Revisar picking · ${TITULO_PICKING} | Logística Firplak` };

const MAX = 40;

export default async function NuevoPickingPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const crudo = params.sol;
  const entries = [...new Set((Array.isArray(crudo) ? crudo : crudo ? [crudo] : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX);

  const acceso = await obtenerAcceso();
  if (!puede(acceso, "picking-traslados.separar")) return <SinAcceso texto="Para generar pickings necesitas el permiso «Separar» de Picking y Traslados." />;

  const volver = <Link className="billing-secondary-button" href={RUTA_PICKING}><ArrowLeft size={16} aria-hidden="true" /> Volver a solicitudes</Link>;
  const escritura = escrituraPermitida();
  const [todas, activas, catalogo, ubicaciones] = await Promise.all([
    solicitudesAbiertas(), lineasEnPickingActivo(escritura.compania), leerCatalogo(), leerUbicaciones(),
  ]);
  const elegidas = todas.filter((s) => entries.includes(s.entry));
  const lineas = elegidas.flatMap((s) => s.lineas).filter((l) => !activas.has(`${l.solicitudEntry}-${l.linea}`));
  const conCatalogo = aLineasPicking(lineas, catalogo, ubicaciones);
  const grupos = consolidarPorPasillo(conCatalogo, ubicaciones);
  const articulos = grupos.reduce((n, g) => n + g.articulos.length, 0);
  const alertas = grupos.reduce((n, g) => n + g.articulos.filter((a) => a.alerta).length, 0);
  const pesados = grupos.reduce((n, g) => n + g.articulos.filter((a) => a.pesado).length, 0);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> REVISAR PICKING</span>
          <h1>Revisar picking</h1>
          <p>Así queda la hoja de picking: un renglón por artículo con la cantidad total, ordenado por pasillo. Si está bien, genéralo; la app crea la lista de picking en SAP.</p>
        </div>
        <div className="billing-heading-actions">{volver}</div>
      </header>

      {articulos === 0 ? (
        <section className="billing-panel">
          <EstadoVacio titulo="No hay líneas para separar" texto="Elige al menos una solicitud con líneas abiertas que no estén ya en un picking." accion={volver} />
        </section>
      ) : (
        <>
          <section className="billing-metrics-grid" aria-label="Resumen del picking">
            <MetricCard label="Artículos" value={formatNumber(articulos)} detail={`${formatNumber(conCatalogo.length)} líneas de ${formatNumber(elegidas.length)} ${elegidas.length === 1 ? "solicitud" : "solicitudes"}`} icon={Boxes} />
            <MetricCard label="Sin ubicación" value={formatNumber(alertas)} detail="Sin pasillo, NC O NE o código P" icon={TriangleAlert} />
            <MetricCard label="MP pesada" value={formatNumber(pesados)} detail="Marcados como pesados en el catálogo" icon={Dumbbell} />
          </section>

          <section className="billing-panel" aria-labelledby="titulo-revisar">
            <div className="billing-table-heading">
              <div>
                <h2 id="titulo-revisar">Solicitudes {elegidas.map((s) => s.num).join(", ")}</h2>
                <p>{[...new Set(elegidas.map((s) => `${s.desde} → ${s.hacia}`))].join(" · ")}</p>
              </div>
              {escritura.permitida ? (
                <GenerarPicking solicitudes={elegidas.map((s) => ({ entry: s.entry, num: s.num }))} articulos={articulos} alertas={alertas} compania={escritura.compania} />
              ) : null}
            </div>
            {!escritura.permitida && (
              <div className="billing-alert pk-aviso" role="status"><Info size={18} aria-hidden="true" /><span>No se puede generar el picking en este entorno. {escritura.motivo}</span></div>
            )}
            <TablaPicking grupos={grupos} />
          </section>
        </>
      )}
    </>
  );
}
