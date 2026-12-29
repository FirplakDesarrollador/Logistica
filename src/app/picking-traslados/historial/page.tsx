import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import { construirQuery, esFechaIso, paginar, parametro, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";
import { companiaSap } from "@/lib/sap/service-layer.ts";
import { listarEntregas } from "@/lib/picking-traslados/datos";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

export const metadata = { title: `Historial de traslados · ${TITULO_PICKING} | Logística Firplak` };

export default async function HistorialPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const desde = esFechaIso(parametro(params, "desde")) ? parametro(params, "desde") : "";
  const hasta = esFechaIso(parametro(params, "hasta")) ? parametro(params, "hasta") : "";
  const estado = ["completas", "pendientes"].includes(parametro(params, "estado")) ? parametro(params, "estado") : "";
  const compania = companiaSap();
  const entregas = await listarEntregas(compania);

  const completa = (e: (typeof entregas)[number]) => e.transferencias.length > 0 && e.transferencias.every((t) => t.estado === "ok");
  const qc = textoComparable(q);
  const filtradas = entregas.filter((e) =>
    (!qc || textoComparable(`${e.id} ${e.listaId} ${e.recibeNombre} ${e.entregaEmail} ${e.solicitudes.join(" ")} ${e.transferencias.map((t) => t.docNum ?? "").join(" ")}`).includes(qc)) &&
    (!desde || e.creadoEl.slice(0, 10) >= desde) && (!hasta || e.creadoEl.slice(0, 10) <= hasta) &&
    (!estado || (estado === "completas") === completa(e)));
  const pagina = paginar(filtradas, Number(parametro(params, "pagina") || 1), 50);
  const aplicados = { q, desde, hasta, estado };
  const href = (p: number) => `${RUTA_PICKING}/historial${construirQuery({ ...aplicados, pagina: p > 1 ? p : undefined })}`;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar entrega", placeholder: "Quién recibe, quién entrega, solicitud o transferencia de SAP" },
    { tipo: "select", nombre: "estado", etiqueta: "Transferencias en SAP", todas: "Todas", opciones: [{ valor: "completas", etiqueta: "Completas" }, { valor: "pendientes", etiqueta: "Con pendientes" }] },
    { tipo: "fecha", nombre: "desde", etiqueta: "Desde" },
    { tipo: "fecha", nombre: "hasta", etiqueta: "Hasta" },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> HISTORIAL</span>
          <h1>Historial de traslados</h1>
          <p>Cada entrega firmada con sus detalles y las transferencias creadas en SAP ({compania}). Abre una para ver lo entregado y la firma.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(aplicados)} campos={campos} valores={aplicados} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-historial">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-historial">{formatNumber(filtradas.length)} de {formatNumber(entregas.length)} entregas</h2>
            <p>Las más recientes primero.</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo={entregas.length ? "No hay entregas con estos filtros" : "Todavía no hay entregas"} texto={entregas.length ? "Cambia o quita algún filtro." : "Las entregas aparecen aquí cuando quien recibe firma."} accion={entregas.length ? <Link className="billing-secondary-button" href={`${RUTA_PICKING}/historial`}>Limpiar filtros</Link> : undefined} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Entregas, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla pk-tabla">
                <thead>
                  <tr>
                    <th scope="col">Entrega</th>
                    <th scope="col">Fecha</th>
                    <th scope="col">Recibió</th>
                    <th scope="col">Entregó</th>
                    <th scope="col">Solicitudes</th>
                    <th scope="col">Almacenes</th>
                    <th scope="col" className="num">Artículos</th>
                    <th scope="col">Transferencias SAP</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((e) => (
                    <tr key={e.id}>
                      <td><Link className="modulo-orden-link" href={`${RUTA_PICKING}/historial/${e.id}`}>#{e.id}</Link><small>Picking #{e.listaId}</small></td>
                      <td>{formatDateTime(e.creadoEl)}</td>
                      <td className="pk-articulo">{e.recibeNombre}<small>{[e.recibeCargo, e.recibePlanta].filter(Boolean).join(" · ")}</small></td>
                      <td>{e.entregaEmail}</td>
                      <td className="pk-solicitudes">{e.solicitudes.join(", ")}</td>
                      <td className="pk-solicitudes">{e.almacenes.join(" · ")}</td>
                      <td className="num">{formatNumber(e.articulos)}</td>
                      <td className="pk-solicitudes">
                        {completa(e)
                          ? e.transferencias.map((t) => t.docNum).join(", ")
                          : <span className="pk-alerta"><TriangleAlert size={13} aria-hidden="true" /> {e.transferencias.filter((t) => t.estado !== "ok").length} sin crear</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total} tamano={pagina.tamano} hrefAnterior={href(pagina.pagina - 1)} hrefSiguiente={href(pagina.pagina + 1)} unidad="entregas" />
          </>
        )}
      </section>
    </>
  );
}
