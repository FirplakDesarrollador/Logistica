import Link from "next/link";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import ChipEstado from "@/components/vab-mp/ChipEstado";
import { construirQuery, esFechaIso, paginar, parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatDateLong, formatNumber } from "@/lib/format";
import { ABIERTA_CERRADA, cargarVisor, conteoPorEstado, EDICION, filtrarLineas, ordenarLineas, type FiltrosVisor } from "@/lib/vab-mp/datos";
import { ESTADOS, RUTA, TITULO_MODULO, type EstadoVab } from "@/lib/vab-mp/types";

export const metadata = { title: `Visor de órdenes · ${TITULO_MODULO} | Logística Firplak` };

function leerFiltros(params: ParametrosUrl): FiltrosVisor {
  const de = <T extends string>(nombre: string, permitidos: readonly T[]) => { const v = parametro(params, nombre); return (permitidos as readonly string[]).includes(v) ? (v as T) : ""; };
  const fecha = (nombre: string) => { const v = parametro(params, nombre); return esFechaIso(v) ? v : ""; };
  return {
    q: parametro(params, "q").slice(0, 80),
    proveedor: parametro(params, "proveedor").slice(0, 50),
    estado: de<EstadoVab>("estado", ESTADOS),
    almacen: parametro(params, "almacen").slice(0, 20),
    linea: de("linea", ABIERTA_CERRADA),
    edicion: de("edicion", EDICION),
    desde: fecha("desde"),
    hasta: fecha("hasta"),
  };
}

const numero = (valor: number | null) => (valor === null ? "—" : formatNumber(valor));

export default async function VisorPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const filtros = leerFiltros(params);
  const visor = await cargarVisor();
  const filtradas = ordenarLineas(filtrarLineas(visor.lineas, filtros));
  const pagina = paginar(filtradas, Number(parametro(params, "pagina") || 1), 50);
  const aplicados = Object.fromEntries(Object.entries(filtros).map(([k, v]) => [k, String(v)]));
  const href = (p: number) => `${RUTA}/visor${construirQuery({ ...aplicados, pagina: p > 1 ? p : undefined })}`;
  const conteo = conteoPorEstado(visor.lineas);

  const proveedores = [...visor.proveedores.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const almacenes = [...new Set(visor.lineas.map((l) => l.warehouse).filter(Boolean))].sort();
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar por OC, artículo o proveedor", placeholder: "Número de OC, código o descripción del artículo, proveedor" },
    { tipo: "select", nombre: "proveedor", etiqueta: "Proveedor", todas: "Todos", opciones: proveedores.map((p) => ({ valor: p.codigo, etiqueta: p.nombre })) },
    { tipo: "select", nombre: "estado", etiqueta: "Estado", opciones: ESTADOS.map((e) => ({ valor: e, etiqueta: `${e} (${formatNumber(conteo[e])})` })) },
    { tipo: "select", nombre: "linea", etiqueta: "Línea en SAP", todas: "Abiertas y cerradas", opciones: [{ valor: "abiertas", etiqueta: "Abiertas" }, { valor: "cerradas", etiqueta: "Cerradas" }] },
    { tipo: "select", nombre: "almacen", etiqueta: "Almacén", todas: "Todos", opciones: almacenes.map((a) => ({ valor: a, etiqueta: a })) },
    { tipo: "select", nombre: "edicion", etiqueta: "Estado manual", todas: "Todas", opciones: [{ valor: "editadas", etiqueta: "Con estado manual" }, { valor: "sin-editar", etiqueta: "Sin estado manual" }] },
    { tipo: "fecha", nombre: "desde", etiqueta: "Entrega desde" },
    { tipo: "fecha", nombre: "hasta", etiqueta: "Entrega hasta" },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> VISOR</span>
          <h1>Visor de órdenes de compra</h1>
          <p>Cada línea de OC con su estado. Primero las atrasadas y pendientes. Selecciona una OC para ver su detalle, su historial o cambiar su estado.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(aplicados)} campos={campos} valores={aplicados} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-visor">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-visor">{formatNumber(filtradas.length)} de {formatNumber(visor.lineas.length)} líneas</h2>
            <p>{filtradas.length === visor.lineas.length ? "Sin filtros aplicados." : "Resultado de los filtros aplicados."}</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo="No hay líneas con estos filtros" texto="Cambia o quita algún filtro para ver resultados." accion={<Link className="billing-secondary-button" href={`${RUTA}/visor`}>Limpiar filtros</Link>} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Líneas de órdenes de compra, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla vab-tabla">
                <thead>
                  <tr>
                    <th scope="col">OC · línea</th>
                    <th scope="col">Proveedor</th>
                    <th scope="col">Artículo</th>
                    <th scope="col" className="num">Cantidad</th>
                    <th scope="col" className="num">Recibido</th>
                    <th scope="col" className="num">Pendiente</th>
                    <th scope="col">Entrega</th>
                    <th scope="col">Cierre</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((l) => (
                    <tr key={`${l.docEntry}-${l.lineNum}`}>
                      <td>
                        <Link className="modulo-orden-link" href={`${RUTA}/linea${construirQuery({ doc: l.docEntry, linea: l.lineNum })}`} aria-label={`Ver OC ${l.orderNumber} línea ${l.lineNumber}`}>{l.orderNumber}</Link>
                        <small>Línea {l.lineNumber} · OC {l.orderStatus.toLowerCase()}</small>
                      </td>
                      <td className="vab-celda-texto">{l.proveedorNombre}<small>{l.supplierCode}</small></td>
                      <td className="vab-celda-texto">{l.itemDescription}<small>{l.itemCode}</small></td>
                      <td className="num">{numero(l.quantity)}</td>
                      <td className="num">{numero(l.received)}</td>
                      <td className="num">{numero(l.pending)}</td>
                      <td>{l.lineDueDate ? formatDateLong(l.lineDueDate) : <span className="modulo-sin-marca">Sin fecha</span>}</td>
                      <td>{l.lineCloseDate ? formatDateLong(l.lineCloseDate) : <span className="modulo-sin-marca">—</span>}</td>
                      <td>{l.warehouse || "—"}</td>
                      <td><ChipEstado estado={l.estado} manual={Boolean(l.manual)} />{l.manual ? <small>Calculado: {l.estadoCalculado}</small> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total} tamano={pagina.tamano} hrefAnterior={href(pagina.pagina - 1)} hrefSiguiente={href(pagina.pagina + 1)} unidad="líneas" />
          </>
        )}
      </section>
    </>
  );
}
