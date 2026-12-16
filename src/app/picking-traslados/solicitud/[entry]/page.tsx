import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ClipboardList, Dumbbell, Info, TriangleAlert } from "lucide-react";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { formatDate, formatNumber } from "@/lib/format";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { alertaDe } from "@/lib/picking-traslados/consolidar";
import { leerCatalogo, leerUbicaciones, lineasEnPickingActivo } from "@/lib/picking-traslados/datos";
import { solicitudesAbiertas } from "@/lib/picking-traslados/sap";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

export const metadata = { title: `Solicitud de traslado · ${TITULO_PICKING} | Logística Firplak` };

// Detalle de una solicitud de traslado abierta: sus líneas abiertas en SAP con pasillo, pesado, alerta y picking.
export default async function SolicitudPage({ params }: { params: Promise<{ entry: string }> }) {
  const { entry } = await params;
  const docEntry = Number(entry);
  if (!Number.isInteger(docEntry) || docEntry <= 0) notFound();
  const escritura = escrituraPermitida();
  const [solicitudes, activas, catalogo, ubicaciones, acceso] = await Promise.all([
    solicitudesAbiertas(), lineasEnPickingActivo(escritura.compania), leerCatalogo(), leerUbicaciones(), obtenerAcceso(),
  ]);
  const volver = <Link className="billing-secondary-button" href={RUTA_PICKING}><ArrowLeft size={16} aria-hidden="true" /> Solicitudes</Link>;
  const s = solicitudes.find((x) => x.entry === docEntry);
  if (!s) {
    return (
      <>
        <header className="billing-heading-row"><div><h1>Solicitud de traslado</h1></div><div className="billing-heading-actions">{volver}</div></header>
        <div className="billing-alert" role="status"><Info size={18} aria-hidden="true" /><span>Esta solicitud ya no está abierta en SAP ({escritura.compania}): se transfirió o se cerró.</span></div>
      </>
    );
  }

  const lineas = s.lineas.map((l) => {
    const art = catalogo.get(l.itemCode);
    const pasillo = art?.pasillo ?? null;
    return { ...l, pasillo, pesado: art?.pesado ?? false, alerta: alertaDe(pasillo, ubicaciones), picking: activas.get(`${s.entry}-${l.linea}`) ?? null };
  });
  const libres = lineas.filter((l) => l.picking === null).length;
  const alertas = lineas.filter((l) => l.picking === null && l.alerta).length;
  const puedeSeparar = puede(acceso, "picking-traslados.separar");

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> SOLICITUD</span>
          <h1>Solicitud {s.num}</h1>
          <p>{formatDate(s.fecha)}{s.vence ? ` · vence ${formatDate(s.vence)}` : ""} · <span className="pk-ruta">{s.desde} → {s.hacia}</span> · SAP {escritura.compania}</p>
        </div>
        <div className="billing-heading-actions">
          {volver}
          {puedeSeparar && libres > 0 && (
            <Link className="billing-primary-button" href={`${RUTA_PICKING}/picking/nuevo?sol=${s.entry}`}><ClipboardList size={16} aria-hidden="true" /> Revisar picking</Link>
          )}
        </div>
      </header>

      <div className="pk-entrega-grid">
        <section className="billing-panel" aria-labelledby="titulo-datos">
          <h2 id="titulo-datos">Datos de la solicitud</h2>
          <dl className="pk-datos">
            <div><dt>Número</dt><dd>{s.num}</dd></div>
            <div><dt>Fecha</dt><dd>{formatDate(s.fecha)}</dd></div>
            {s.vence && <div><dt>Vence</dt><dd>{formatDate(s.vence)}</dd></div>}
            <div><dt>Desde</dt><dd>{s.desde}</dd></div>
            <div><dt>Hacia</dt><dd>{s.hacia}</dd></div>
            <div><dt>Comentario</dt><dd>{s.comentario || "—"}</dd></div>
          </dl>
        </section>
        <section className="billing-panel" aria-labelledby="titulo-estado">
          <h2 id="titulo-estado">Estado</h2>
          <dl className="pk-datos">
            <div><dt>Líneas abiertas</dt><dd>{formatNumber(lineas.length)}</dd></div>
            <div><dt>Sin picking</dt><dd>{formatNumber(libres)}</dd></div>
            <div><dt>Sin ubicación</dt><dd>{alertas > 0 ? <span className="pk-alerta"><TriangleAlert size={13} aria-hidden="true" /> {formatNumber(alertas)}</span> : "0"}</dd></div>
            <div><dt>En picking</dt><dd>{[...new Set(lineas.map((l) => l.picking).filter((p): p is number => p !== null))].map((id) => <Link key={id} className="modulo-orden-link" href={`${RUTA_PICKING}/picking/${id}`}>#{id} </Link>)}{lineas.every((l) => l.picking === null) && "—"}</dd></div>
          </dl>
        </section>
      </div>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-lineas">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-lineas">{formatNumber(lineas.length)} líneas abiertas</h2>
            <p>Las líneas ya cerradas en SAP no se muestran. El pasillo y la marca de pesado salen de «Pasillos y almacenes».</p>
          </div>
        </div>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Líneas de la solicitud, desplazable horizontalmente">
          <table className="billing-data-table modulo-tabla pk-tabla">
            <thead>
              <tr>
                <th scope="col">Línea</th>
                <th scope="col">Artículo</th>
                <th scope="col" className="num">Solicitado</th>
                <th scope="col" className="num">Pendiente</th>
                <th scope="col">Unidad</th>
                <th scope="col">Pasillo</th>
                <th scope="col">Desde → hacia</th>
                <th scope="col">Picking</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.linea}>
                  <td>{l.linea}</td>
                  <td className="pk-articulo">{l.descripcion || l.itemCode}<small>{l.itemCode}</small></td>
                  <td className="num">{formatNumber(l.cantidad)}</td>
                  <td className="num"><strong>{formatNumber(l.pendiente)}</strong></td>
                  <td>{l.unidad || "—"}</td>
                  <td>
                    <span className="pk-marcas">
                      {l.alerta ? <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> {l.pasillo ?? "Sin pasillo"}</span> : l.pasillo}
                      {l.pesado && <span className="pk-marca pesado"><Dumbbell size={12} aria-hidden="true" /> Pesada</span>}
                    </span>
                  </td>
                  <td className="pk-ruta">{l.desde} → {l.hacia}</td>
                  <td>{l.picking !== null ? <Link className="modulo-orden-link" href={`${RUTA_PICKING}/picking/${l.picking}`}>#{l.picking}</Link> : <span className="modulo-sin-marca">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
