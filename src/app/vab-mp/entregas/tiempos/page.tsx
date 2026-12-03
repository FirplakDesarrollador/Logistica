import Link from "next/link";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import { EditarTiempos } from "@/components/entregas/AccionesPanel";
import { tienePermiso } from "@/lib/auth/acceso";
import { construirQuery, paginar, parametro, parametroDe, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { leerProveedores } from "@/lib/entregas/datos";
import { RUTA_ENTREGAS, TITULO_ENTREGAS } from "@/lib/entregas/types";
import { formatDateTime, formatNumber } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: `Tiempos de proveedores · ${TITULO_ENTREGAS} | Logística Firplak` };

const FILTROS = ["", "activos", "inactivos", "sin-tiempos"] as const;
const RUTA = `${RUTA_ENTREGAS}/tiempos`;

export default async function TiemposPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const filtro = parametroDe(params, "filtro", FILTROS, "");
  const db = await createClient();
  const [proveedores, puedeEditar] = await Promise.all([leerProveedores(db), tienePermiso("entregas.configurar")]);

  const texto = textoComparable(q);
  const lista = proveedores
    .filter((p) => !texto || textoComparable(`${p.nombre} ${p.codigo_proveedor ?? ""}`).includes(texto))
    .filter((p) => filtro === "" || (filtro === "activos" ? p.notificaciones_activas : filtro === "inactivos" ? !p.notificaciones_activas : p.lead_time_dias === null || p.aviso_dias === null));
  const activos = proveedores.filter((p) => p.notificaciones_activas).length;
  const pagina = paginar(lista, Number(parametro(params, "pagina") || 1), 50);
  const valores = { q, filtro };
  const href = (n: number) => `${RUTA}${construirQuery({ ...valores, pagina: n > 1 ? n : undefined })}`;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar proveedor", placeholder: "Nombre o código" },
    { tipo: "select", nombre: "filtro", etiqueta: "Notificaciones", todas: "Todos", opciones: [{ valor: "activos", etiqueta: "Activas" }, { valor: "inactivos", etiqueta: "Inactivas" }, { valor: "sin-tiempos", etiqueta: "Sin tiempos" }] },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ENTREGAS <span>·</span> TIEMPOS</span>
          <h1>Tiempos de proveedores</h1>
          <p>Lead time y tiempo de aviso de cada proveedor. La solicitud de confirmación sale el día de entrega menos el tiempo de aviso. Solo reciben correos los proveedores con notificaciones activas.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-tiempos">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-tiempos">{formatNumber(lista.length)} de {formatNumber(proveedores.length)} proveedores</h2>
            <p>{formatNumber(activos)} con notificaciones activas.</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo="No hay proveedores con esta búsqueda" texto="Cambia o quita los filtros." accion={<Link className="billing-secondary-button" href={RUTA}>Ver todos</Link>} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Tiempos de proveedores, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla vab-tabla">
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col" className="num">Lead time (días)</th>
                    <th scope="col" className="num">Aviso (días)</th>
                    <th scope="col">Notificaciones</th>
                    <th scope="col">Observación</th>
                    {puedeEditar && <th scope="col"><span className="sr-only">Acciones</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((p) => (
                    <tr key={p.id}>
                      <td className="vab-celda-texto">
                        <strong>{p.nombre}</strong>
                        <small>{p.codigo_proveedor ?? "Sin código de SAP"}</small>
                        {p.actualizado_por !== "sistema" ? <small>Editado por {p.actualizado_por} el {formatDateTime(p.actualizado_el)}</small> : null}
                      </td>
                      <td className="num">{p.lead_time_dias ?? "—"}</td>
                      <td className="num">{p.aviso_dias ?? "—"}</td>
                      <td><span className={`entregas-estado ${p.notificaciones_activas ? "verde" : "gris"}`}>{p.notificaciones_activas ? "Activas" : "Inactivas"}</span></td>
                      <td className="vab-celda-texto">{p.observacion ?? "—"}</td>
                      {puedeEditar && (
                        <td><EditarTiempos id={p.id} nombre={p.nombre} codigo={p.codigo_proveedor} leadTime={p.lead_time_dias} aviso={p.aviso_dias} activo={p.notificaciones_activas} observacion={p.observacion} /></td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total} tamano={pagina.tamano} hrefAnterior={href(pagina.pagina - 1)} hrefSiguiente={href(pagina.pagina + 1)} unidad="proveedores" />
          </>
        )}
      </section>
    </>
  );
}
