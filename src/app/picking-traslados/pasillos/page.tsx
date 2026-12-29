import Link from "next/link";
import { Dumbbell, MapPinned, TriangleAlert, Warehouse } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import { MetricCard } from "@/components/MetricCard";
import { EditarArticulo, PlantasAlmacen } from "@/components/picking-traslados/EditarCatalogo";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { construirQuery, paginar, parametro, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";
import { leerAlmacenPlantas, leerCatalogoCompleto, leerPlantas, leerUbicaciones, ultimosCambiosCatalogo } from "@/lib/picking-traslados/datos";
import { almacenesSap } from "@/lib/picking-traslados/sap";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

export const metadata = { title: `Pasillos y almacenes · ${TITULO_PICKING} | Logística Firplak` };

const describir = (v: Record<string, unknown> | null) => (v ? `${v.pasillo ? `pasillo ${v.pasillo}` : "sin pasillo"}${v.pesado ? ", pesada" : ""}` : "—");

export default async function PasillosPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const pasilloFiltro = parametro(params, "pasillo").slice(0, 30);
  const pesadoFiltro = ["si", "no"].includes(parametro(params, "pesado")) ? parametro(params, "pesado") : "";
  const [catalogo, ubicaciones, almacenPlantas, plantas, almacenes, cambios, acceso] = await Promise.all([
    leerCatalogoCompleto(), leerUbicaciones(), leerAlmacenPlantas(), leerPlantas(), almacenesSap(), ultimosCambiosCatalogo(), obtenerAcceso(),
  ]);
  const editable = puede(acceso, "picking-traslados.pasillos");
  const opciones = [...ubicaciones.values()].sort((a, b) => a.orden - b.orden).map((u) => ({ codigo: u.codigo, significado: u.significado }));

  const qc = textoComparable(q);
  const filtrados = catalogo.filter((a) =>
    (!qc || textoComparable(`${a.itemCode} ${a.descripcion ?? ""}`).includes(qc)) &&
    (!pasilloFiltro || (pasilloFiltro === "SIN" ? !a.pasillo : a.pasillo === pasilloFiltro)) &&
    (!pesadoFiltro || (pesadoFiltro === "si") === a.pesado));
  const pagina = paginar(filtrados, Number(parametro(params, "pagina") || 1), 50);
  const aplicados = { q, pasillo: pasilloFiltro, pesado: pesadoFiltro };
  const href = (p: number) => `${RUTA_PICKING}/pasillos${construirQuery({ ...aplicados, pagina: p > 1 ? p : undefined })}`;
  const conteo = new Map<string, number>();
  for (const a of catalogo) conteo.set(a.pasillo ?? "SIN", (conteo.get(a.pasillo ?? "SIN") ?? 0) + 1);
  const sinUbicacion = catalogo.filter((a) => !a.pasillo || ubicaciones.get(a.pasillo)?.alerta).length;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar artículo", placeholder: "Código o descripción" },
    { tipo: "select", nombre: "pasillo", etiqueta: "Pasillo", todas: "Todos", opciones: [...opciones.map((o) => ({ valor: o.codigo, etiqueta: `${o.codigo} (${formatNumber(conteo.get(o.codigo) ?? 0)})` })), { valor: "SIN", etiqueta: `Sin pasillo (${formatNumber(conteo.get("SIN") ?? 0)})` }] },
    { tipo: "select", nombre: "pesado", etiqueta: "MP pesada", todas: "Todas", opciones: [{ valor: "si", etiqueta: "Pesadas" }, { valor: "no", etiqueta: "No pesadas" }] },
  ];
  const nombresPlantas = plantas.map((p) => p.planta);
  const almacenesActivos = almacenes.filter((a) => a.activo || almacenPlantas.has(a.codigo));

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> PASILLOS Y ALMACENES</span>
          <h1>Pasillos y almacenes</h1>
          <p>Dónde se guarda cada artículo (antes la hoja TOTAL MP) y qué plantas pueden recibir en cada almacén. Los cambios quedan en el historial.</p>
        </div>
        {editable && <div className="billing-heading-actions"><EditarArticulo articulo={null} ubicaciones={opciones} /></div>}
      </header>

      <section className="billing-metrics-grid" aria-label="Resumen del catálogo">
        <MetricCard label="Artículos en el catálogo" value={formatNumber(catalogo.length)} detail={`${formatNumber(ubicaciones.size)} códigos de pasillo`} icon={MapPinned} />
        <MetricCard label="Sin ubicación" value={formatNumber(sinUbicacion)} detail="Sin pasillo, NC O NE o código P: salen con alerta" icon={TriangleAlert} />
        <MetricCard label="MP pesada" value={formatNumber(catalogo.filter((a) => a.pesado).length)} detail="Marcados como pesados" icon={Dumbbell} />
      </section>

      <FiltrosBorrador key={JSON.stringify(aplicados)} campos={campos} valores={aplicados} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-catalogo">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-catalogo">{formatNumber(filtrados.length)} de {formatNumber(catalogo.length)} artículos</h2>
            <p>{editable ? "Usa el lápiz para cambiar el pasillo o la marca de pesado." : "Solo consulta: para editar necesitas el permiso «Pasillos»."}</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo="No hay artículos con estos filtros" texto="Cambia o quita algún filtro." accion={<Link className="billing-secondary-button" href={`${RUTA_PICKING}/pasillos`}>Limpiar filtros</Link>} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Catálogo de artículos, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla pk-tabla">
                <thead>
                  <tr>
                    <th scope="col">Artículo</th>
                    <th scope="col">Pasillo</th>
                    <th scope="col">MP pesada</th>
                    <th scope="col">Último cambio</th>
                    {editable && <th scope="col"><span className="sr-only">Editar</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((a) => {
                    const u = a.pasillo ? ubicaciones.get(a.pasillo) : undefined;
                    return (
                      <tr key={a.itemCode}>
                        <td className="pk-articulo">{a.descripcion || "—"}<small>{a.itemCode}</small></td>
                        <td>{a.pasillo ? (u?.alerta ? <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> {a.pasillo}</span> : a.pasillo) : <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> Sin pasillo</span>}</td>
                        <td>{a.pesado ? <span className="pk-marca pesado"><Dumbbell size={12} aria-hidden="true" /> Pesada</span> : <span className="modulo-sin-marca">—</span>}</td>
                        <td>{a.actualizadoPor === "sql" ? <span className="modulo-sin-marca">Carga inicial del Excel</span> : <>{formatDateTime(a.actualizadoEl)}<small>{a.actualizadoPor}</small></>}</td>
                        {editable && <td><EditarArticulo articulo={a} ubicaciones={opciones} /></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total} tamano={pagina.tamano} hrefAnterior={href(pagina.pagina - 1)} hrefSiguiente={href(pagina.pagina + 1)} unidad="artículos" />
          </>
        )}
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-almacenes">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-almacenes"><Warehouse size={18} aria-hidden="true" /> Quién puede recibir en cada almacén</h2>
            <p>Al firmar una entrega, quien recibe debe ser de una de estas plantas (según empleados). Un almacén sin plantas no se puede entregar.</p>
          </div>
        </div>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Almacenes y plantas, desplazable horizontalmente">
          <table className="billing-data-table modulo-tabla pk-tabla">
            <thead><tr><th scope="col">Almacén</th><th scope="col">Plantas que reciben</th></tr></thead>
            <tbody>
              {almacenesActivos.map((a) => (
                <tr key={a.codigo}>
                  <td className="pk-articulo">{a.codigo}<small>{a.nombre}{a.activo ? "" : " · inactivo en SAP"}</small></td>
                  <td><PlantasAlmacen almacen={a.codigo} asignadas={almacenPlantas.get(a.codigo) ?? []} plantas={nombresPlantas} editable={editable} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="pk-entrega-grid">
        <section className="billing-panel" aria-labelledby="titulo-codigos">
          <h2 id="titulo-codigos">Códigos de pasillo</h2>
          <ul className="pk-codigos">
            {opciones.map((o) => (
              <li key={o.codigo}>
                <strong className={ubicaciones.get(o.codigo)?.alerta ? "pk-alerta" : undefined}>{o.codigo}</strong>
                <span>{o.significado}</span>
                <small>{formatNumber(conteo.get(o.codigo) ?? 0)} artículos</small>
              </li>
            ))}
          </ul>
        </section>
        <section className="billing-panel" aria-labelledby="titulo-cambios">
          <h2 id="titulo-cambios">Últimos cambios</h2>
          {cambios.length === 0 ? <p className="modulo-sin-marca">Todavía no hay cambios desde la app.</p> : (
            <ul className="pk-escrituras">
              {cambios.map((c) => (
                <li key={c.id} className="ok">
                  <strong>{c.itemCode}</strong>
                  <span>{c.accion === "crear" ? `Agregado: ${describir(c.despues)}` : c.accion === "eliminar" ? "Eliminado" : `${describir(c.antes)} → ${describir(c.despues)}`}</span>
                  <small>{formatDateTime(c.hechoEl)} · {c.hechoPor}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
