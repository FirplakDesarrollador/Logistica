import Link from "next/link";
import { ClipboardList, Info, PackageSearch, TriangleAlert } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import { MetricCard } from "@/components/MetricCard";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { esFechaIso, parametro, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { formatDate, formatNumber } from "@/lib/format";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { alertaDe } from "@/lib/picking-traslados/consolidar";
import { leerCatalogo, leerUbicaciones, lineasEnPickingActivo } from "@/lib/picking-traslados/datos";
import { solicitudesAbiertas } from "@/lib/picking-traslados/sap";
import { RUTA_PICKING, TITULO_PICKING, type Solicitud } from "@/lib/picking-traslados/types";

// Las acciones de esta página escriben en SAP; con conexiones lentas pueden tardar varios minutos.
export const maxDuration = 300;

export const metadata = { title: `Solicitudes de traslado · ${TITULO_PICKING} | Logística Firplak` };

type Filtros = { q: string; desde: string; hacia: string; fecha: string };

function leerFiltros(params: ParametrosUrl): Filtros {
  const fecha = parametro(params, "fecha");
  return {
    q: parametro(params, "q").slice(0, 80),
    desde: parametro(params, "desde").slice(0, 20),
    hacia: parametro(params, "hacia").slice(0, 20),
    fecha: esFechaIso(fecha) ? fecha : "",
  };
}

function filtrar(solicitudes: Solicitud[], f: Filtros) {
  const q = textoComparable(f.q);
  return solicitudes.filter((s) =>
    (!f.desde || s.desde === f.desde) &&
    (!f.hacia || s.hacia === f.hacia) &&
    (!f.fecha || s.fecha >= f.fecha) &&
    (!q || textoComparable(`${s.num} ${s.comentario} ${s.lineas.map((l) => `${l.itemCode} ${l.descripcion}`).join(" ")}`).includes(q)));
}

export default async function SolicitudesPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const filtros = leerFiltros(params);
  const escritura = escrituraPermitida();
  const [solicitudes, activas, catalogo, ubicaciones, acceso] = await Promise.all([
    solicitudesAbiertas(), lineasEnPickingActivo(escritura.compania), leerCatalogo(), leerUbicaciones(), obtenerAcceso(),
  ]);
  const puedeSeparar = puede(acceso, "picking-traslados.separar");

  const filas = filtrar(solicitudes, filtros).map((s) => {
    const libres = s.lineas.filter((l) => !activas.has(`${s.entry}-${l.linea}`));
    const pickings = [...new Set(s.lineas.map((l) => activas.get(`${s.entry}-${l.linea}`)).filter((x): x is number => x !== undefined))];
    const alertas = libres.filter((l) => alertaDe(catalogo.get(l.itemCode)?.pasillo ?? null, ubicaciones) !== null).length;
    return { s, libres: libres.length, pickings, alertas };
  });
  const totalLibres = solicitudes.reduce((n, s) => n + s.lineas.filter((l) => !activas.has(`${s.entry}-${l.linea}`)).length, 0);
  const enPicking = new Set([...activas.values()]).size;

  const aplicados = Object.fromEntries(Object.entries(filtros).map(([k, v]) => [k, String(v)]));
  const almacenesDesde = [...new Set(solicitudes.map((s) => s.desde))].sort();
  const almacenesHacia = [...new Set(solicitudes.map((s) => s.hacia))].sort();
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar solicitud", placeholder: "Número de solicitud, comentario, código o descripción del artículo" },
    { tipo: "select", nombre: "desde", etiqueta: "Desde almacén", todas: "Todos", opciones: almacenesDesde.map((a) => ({ valor: a, etiqueta: a })) },
    { tipo: "select", nombre: "hacia", etiqueta: "Hacia almacén", todas: "Todos", opciones: almacenesHacia.map((a) => ({ valor: a, etiqueta: a })) },
    { tipo: "fecha", nombre: "fecha", etiqueta: "Creadas desde" },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">LOGÍSTICA <span>·</span> PICKING Y TRASLADOS</span>
          <h1>Solicitudes de traslado</h1>
          <p>Solicitudes abiertas en SAP ({escritura.compania}), de todas las bodegas. Elige las que vas a separar y revisa el picking antes de generarlo.</p>
        </div>
      </header>

      {!escritura.permitida && (
        <div className="billing-alert pk-aviso" role="status">
          <Info size={18} aria-hidden="true" />
          <span>Puedes consultar las solicitudes, pero en este entorno la app no puede escribir en SAP. {escritura.motivo}</span>
        </div>
      )}

      <section className="billing-metrics-grid" aria-label="Resumen">
        <MetricCard label="Solicitudes abiertas" value={formatNumber(solicitudes.length)} detail="Con al menos una línea abierta en SAP" icon={PackageSearch} />
        <MetricCard label="Líneas sin picking" value={formatNumber(totalLibres)} detail="Abiertas y fuera de un picking activo" icon={TriangleAlert} />
        <MetricCard label="Pickings activos" value={formatNumber(enPicking)} detail="Por separar o por entregar" icon={ClipboardList} />
      </section>

      <FiltrosBorrador key={JSON.stringify(aplicados)} campos={campos} valores={aplicados} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-solicitudes">
        <form method="get" action={`${RUTA_PICKING}/picking/nuevo`}>
          <div className="billing-table-heading">
            <div>
              <h2 id="titulo-solicitudes">{formatNumber(filas.length)} de {formatNumber(solicitudes.length)} solicitudes</h2>
              <p>Las más recientes primero. Toca el número para ver el detalle. Marca las solicitudes y pulsa «Revisar picking»; todavía no se escribe nada en SAP.</p>
            </div>
            {puedeSeparar && filas.length > 0 && (
              <button type="submit" className="billing-primary-button"><ClipboardList size={16} aria-hidden="true" /> Revisar picking</button>
            )}
          </div>
          {filas.length === 0 ? (
            <EstadoVacio titulo="No hay solicitudes con estos filtros" texto="Cambia o quita algún filtro para ver resultados." accion={<Link className="billing-secondary-button" href={RUTA_PICKING}>Limpiar filtros</Link>} />
          ) : (
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Solicitudes de traslado abiertas, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla pk-tabla">
                <thead>
                  <tr>
                    {puedeSeparar && <th scope="col"><span className="sr-only">Elegir</span></th>}
                    <th scope="col">Solicitud</th>
                    <th scope="col">Fecha</th>
                    <th scope="col">Desde → hacia</th>
                    <th scope="col" className="num">Líneas abiertas</th>
                    <th scope="col">Alertas</th>
                    <th scope="col">Comentario</th>
                    <th scope="col">Picking</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map(({ s, libres, pickings, alertas }) => (
                    <tr key={s.entry}>
                      {puedeSeparar && (
                        <td>
                          <input type="checkbox" name="sol" value={s.entry} id={`sol-${s.entry}`} disabled={libres === 0} className="pk-check" aria-label={`Elegir la solicitud ${s.num}`} />
                        </td>
                      )}
                      <td><Link href={`${RUTA_PICKING}/solicitud/${s.entry}`} className="pk-numero modulo-orden-link" aria-label={`Ver el detalle de la solicitud ${s.num}`}>{s.num}</Link></td>
                      <td>{formatDate(s.fecha)}</td>
                      <td className="pk-ruta">{s.desde} → {s.hacia}</td>
                      <td className="num">{formatNumber(libres)}{libres < s.lineas.length ? <small>de {formatNumber(s.lineas.length)}</small> : null}</td>
                      <td>{alertas > 0 ? <span className="pk-alerta"><TriangleAlert size={13} aria-hidden="true" /> {alertas} sin ubicación</span> : <span className="modulo-sin-marca">—</span>}</td>
                      <td className="pk-comentario">{s.comentario || <span className="modulo-sin-marca">—</span>}</td>
                      <td>{pickings.length ? pickings.map((id) => <Link key={id} className="modulo-orden-link" href={`${RUTA_PICKING}/picking/${id}`}>#{id}</Link>) : <span className="modulo-sin-marca">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </form>
      </section>
    </>
  );
}
