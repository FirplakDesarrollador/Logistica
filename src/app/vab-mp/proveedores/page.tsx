import Link from "next/link";
import { tienePermiso } from "@/lib/auth/acceso";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import Paginacion from "@/components/datos/Paginacion";
import EditarCorreos from "@/components/vab-mp/EditarCorreos";
import { construirQuery, paginar, parametro, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cargarVisor } from "@/lib/vab-mp/datos";
import { RUTA, TITULO_MODULO, type Correo } from "@/lib/vab-mp/types";

export const metadata = { title: `Proveedores y correos · ${TITULO_MODULO} | Logística Firplak` };

function ValorCorreo({ correo }: { correo: Correo }) {
  if (!correo.valor) return <span className="modulo-sin-marca">Sin correo</span>;
  return (
    <>
      <span className="vab-correo">{correo.valor}</span>
      {correo.editado ? <small className="vab-editado">Editado · en SAP: {correo.sap ?? "sin correo"}</small> : null}
    </>
  );
}

export default async function ProveedoresPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const soloEditados = parametro(params, "editados") === "si";
  const [visor, puedeEditar] = await Promise.all([cargarVisor(), tienePermiso("vab-mp.editar")]);

  const ordenesPorProveedor = new Map<string, number>();
  for (const l of visor.lineas) ordenesPorProveedor.set(l.supplierCode, (ordenesPorProveedor.get(l.supplierCode) ?? 0) + 1);
  const contactos = [...visor.contactos.values()];
  const contactosPorProveedor = new Map<string, typeof contactos>();
  for (const c of contactos) contactosPorProveedor.set(c.codigoProveedor, [...(contactosPorProveedor.get(c.codigoProveedor) ?? []), c]);

  const texto = textoComparable(q);
  const lista = [...visor.proveedores.values()]
    .filter((p) => !texto || textoComparable(`${p.nombre} ${p.codigo} ${p.correoPrincipal.valor ?? ""}`).includes(texto))
    .filter((p) => !soloEditados || p.correoPrincipal.editado || p.correosContactos.editado || (contactosPorProveedor.get(p.codigo) ?? []).some((c) => c.correo.editado))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const pagina = paginar(lista, Number(parametro(params, "pagina") || 1), 25);
  const valores = { q, editados: soloEditados ? "si" : "" };
  const href = (p: number) => `${RUTA}/proveedores${construirQuery({ ...valores, pagina: p > 1 ? p : undefined })}`;
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar proveedor", placeholder: "Nombre, código o correo del proveedor" },
    { tipo: "select", nombre: "editados", etiqueta: "Correos", todas: "Todos", opciones: [{ valor: "si", etiqueta: "Solo editados en la app" }] },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> PROVEEDORES</span>
          <h1>Proveedores y correos</h1>
          <p>Correos de cada proveedor y de los contactos asignados a sus órdenes. Los cambios se guardan en la plataforma (SAP no se modifica) y quedan en el historial.</p>
        </div>
      </header>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-proveedores">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-proveedores">{formatNumber(lista.length)} de {formatNumber(visor.proveedores.size)} proveedores</h2>
            <p>Proveedores con líneas en el visor (año anterior y actual).</p>
          </div>
        </div>
        {pagina.total === 0 ? (
          <EstadoVacio titulo="No hay proveedores con esta búsqueda" texto="Cambia o quita la búsqueda." accion={<Link className="billing-secondary-button" href={`${RUTA}/proveedores`}>Ver todos</Link>} />
        ) : (
          <>
            <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Proveedores y correos, desplazable horizontalmente">
              <table className="billing-data-table modulo-tabla vab-tabla">
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col">Correo principal</th>
                    <th scope="col">Correos de contactos</th>
                    <th scope="col">Contactos de OC</th>
                    <th scope="col"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.filas.map((p) => (
                    <tr key={p.codigo}>
                      <td className="vab-celda-texto">
                        <Link className="modulo-orden-link" href={`${RUTA}/visor${construirQuery({ proveedor: p.codigo })}`}>{p.nombre}</Link>
                        <small>{p.codigo} · {formatNumber(ordenesPorProveedor.get(p.codigo) ?? 0)} líneas</small>
                        {p.editadoEl ? <small>Editado por {p.editadoPor} el {formatDateTime(p.editadoEl)}</small> : null}
                      </td>
                      <td className="vab-celda-correo"><ValorCorreo correo={p.correoPrincipal} /></td>
                      <td className="vab-celda-correo"><ValorCorreo correo={p.correosContactos} /></td>
                      <td className="vab-celda-correo">
                        {(contactosPorProveedor.get(p.codigo) ?? []).length ? (
                          <ul className="vab-contactos">
                            {(contactosPorProveedor.get(p.codigo) ?? []).map((c) => (
                              <li key={c.codigo}>
                                <span><strong>{c.nombre ?? `Contacto ${c.codigo}`}</strong> <ValorCorreo correo={c.correo} /></span>
                                {puedeEditar && <EditarCorreos tipo="contacto" codigo={c.codigo} nombre={c.nombre ?? String(c.codigo)} correo={c.correo.valor} sapCorreo={c.correo.sap} />}
                              </li>
                            ))}
                          </ul>
                        ) : <span className="modulo-sin-marca">Sin contactos asignados</span>}
                      </td>
                      <td>
                        {puedeEditar && <EditarCorreos tipo="proveedor" codigo={p.codigo} nombre={p.nombre} correoPrincipal={p.correoPrincipal.valor} correosContactos={p.correosContactos.valor} sapPrincipal={p.correoPrincipal.sap} sapContactos={p.correosContactos.sap} />}
                      </td>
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
