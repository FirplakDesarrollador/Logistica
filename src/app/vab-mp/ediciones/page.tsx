import Link from "next/link";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import { construirQuery, parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";
import { leerEdiciones, TABLAS } from "@/lib/vab-mp/ediciones";
import { RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

export const metadata = { title: `Historial de ediciones · ${TITULO_MODULO} | Logística Firplak` };

const TIPOS = [
  { valor: TABLAS.estadoManual, etiqueta: "Estado de líneas" },
  { valor: TABLAS.correoProveedor, etiqueta: "Correos de proveedores" },
  { valor: TABLAS.correoContacto, etiqueta: "Correos de contactos" },
];
const CAMPOS: Record<string, string> = { estado: "Estado", correo_principal: "Correo principal", correos_contactos: "Correos de contactos", correo: "Correo del contacto" };
const ACCIONES = { FIJAR: "Fijó", CAMBIAR: "Cambió", QUITAR: "Quitó" } as const;

export default async function EdicionesPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const tabla = TIPOS.some((t) => t.valor === parametro(params, "tipo")) ? parametro(params, "tipo") : "";
  const q = parametro(params, "q").slice(0, 80);
  const paginaPedida = Math.max(1, Number(parametro(params, "pagina")) || 1);
  const tamano = 50;
  const { filas, total } = await leerEdiciones({ pagina: paginaPedida, tamano, tabla: tabla || undefined, buscar: q || undefined });
  const paginas = Math.max(1, Math.ceil(total / tamano));
  const valores = { q, tipo: tabla };
  const href = (p: number) => `${RUTA}/ediciones${construirQuery({ ...valores, pagina: p > 1 ? p : undefined })}`;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar", placeholder: "OC, proveedor, contacto, usuario o valor" },
    { tipo: "select", nombre: "tipo", etiqueta: "Qué se editó", todas: "Todo", opciones: TIPOS },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> HISTORIAL</span>
          <h1>Historial de ediciones</h1>
          <p>Todo lo que el área ha cambiado en la plataforma: estados fijados a mano y correos. No se puede modificar ni borrar.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-ediciones">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-ediciones">{formatNumber(total)} {total === 1 ? "edición" : "ediciones"}</h2>
            <p>La más reciente primero.</p>
          </div>
        </div>
        {filas.length === 0 ? (
          <EstadoVacio titulo={q || tabla ? "No hay ediciones con estos filtros" : "Todavía no hay ediciones"} texto={q || tabla ? "Cambia o quita algún filtro." : "Cuando alguien fije un estado o edite un correo, aparecerá aquí."} accion={q || tabla ? <Link className="billing-secondary-button" href={`${RUTA}/ediciones`}>Limpiar filtros</Link> : undefined} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Historial de ediciones, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla vab-tabla">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Qué</th>
                    <th scope="col">Cambio</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">Quién</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((e) => {
                    const [doc, linea] = e.tabla === TABLAS.estadoManual ? e.clave.split("-") : [];
                    return (
                      <tr key={e.id}>
                        <td>{formatDateTime(e.fecha)}</td>
                        <td className="vab-celda-texto">
                          {doc ? <Link className="modulo-orden-link" href={`${RUTA}/linea${construirQuery({ doc, linea })}`}>{e.referencia}</Link> : e.referencia}
                          <small>{ACCIONES[e.accion]} · {CAMPOS[e.campo] ?? e.campo}</small>
                        </td>
                        <td className="vab-celda-correo">{e.valorAnterior ?? <span className="modulo-sin-marca">(SAP)</span>} → {e.valorNuevo ?? <span className="modulo-sin-marca">(SAP / automático)</span>}</td>
                        <td className="modulo-celda-comentario">{e.motivo ?? <span className="modulo-sin-marca">—</span>}</td>
                        <td>{e.usuario}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={Math.min(paginaPedida, paginas)} paginas={paginas} total={total} tamano={tamano} hrefAnterior={href(paginaPedida - 1)} hrefSiguiente={href(paginaPedida + 1)} unidad="ediciones" />
          </>
        )}
      </section>
    </>
  );
}

