import Link from "next/link";
import { PackageSearch } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import ChipLista from "@/components/picking-traslados/ChipLista";
import { formatDateTime, formatNumber } from "@/lib/format";
import { companiaSap } from "@/lib/sap/service-layer.ts";
import { listarPickings } from "@/lib/picking-traslados/datos";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

export const metadata = { title: `Pickings · ${TITULO_PICKING} | Logística Firplak` };

export default async function PickingsPage() {
  const compania = companiaSap();
  const pickings = await listarPickings(compania);
  const orden = { generada: 0, separada: 1, entregada: 2, anulada: 3 } as const;
  const filas = [...pickings].sort((a, b) => orden[a.estado] - orden[b.estado] || b.id - a.id);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> PICKINGS</span>
          <h1>Pickings</h1>
          <p>Pickings generados en la app para {compania}. Primero los que están por separar y por entregar.</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-primary-button" href={RUTA_PICKING}><PackageSearch size={16} aria-hidden="true" /> Nuevo picking</Link>
        </div>
      </header>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-pickings">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-pickings">{formatNumber(filas.length)} {filas.length === 1 ? "picking" : "pickings"}</h2>
            <p>Los últimos 200.</p>
          </div>
        </div>
        {filas.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay pickings" texto="Elige solicitudes de traslado y genera el primer picking." accion={<Link className="billing-secondary-button" href={RUTA_PICKING}>Ir a solicitudes</Link>} />
        ) : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Pickings, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla pk-tabla">
              <thead>
                <tr>
                  <th scope="col">Picking</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Lista en SAP</th>
                  <th scope="col">Solicitudes</th>
                  <th scope="col">Almacenes</th>
                  <th scope="col" className="num">Líneas</th>
                  <th scope="col">Generado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((p) => (
                  <tr key={p.id}>
                    <td><Link className="modulo-orden-link" href={`${RUTA_PICKING}/picking/${p.id}`}>#{p.id}</Link></td>
                    <td><ChipLista estado={p.estado} /></td>
                    <td>{p.sapPicklist ?? <span className="pk-alerta">Pendiente</span>}</td>
                    <td className="pk-solicitudes">{p.solicitudes.join(", ")}</td>
                    <td className="pk-solicitudes">{p.almacenes.join(" · ")}</td>
                    <td className="num">{formatNumber(p.lineas)}</td>
                    <td>{formatDateTime(p.creadoEl)}<small>{p.creadoPor}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
