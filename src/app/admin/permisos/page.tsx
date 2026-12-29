import Link from "next/link";
import { History, KeyRound, ShieldCheck, Users } from "lucide-react";
import EditarPersona from "@/components/admin/EditarPersona";
import { MetricCard } from "@/components/MetricCard";
import { ACCION_TEXTO, cargarPermisos } from "@/lib/auth/admin";
import { CATALOGO_PERMISOS, PERMISOS_POR_MODULO } from "@/lib/auth/permisos";
import { getSessionUser } from "@/lib/auth/session";
import { parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: "Permisos | Logística Firplak" };

const VISTAS = [
  { clave: "personas", etiqueta: "Personas", icon: Users },
  { clave: "historial", etiqueta: "Historial", icon: History },
] as const;

const etiquetaPermiso = new Map(CATALOGO_PERMISOS.map((p) => [p.permiso, `${p.modulo} · ${p.accion}`]));

/** Permisos de una persona agrupados por módulo: «Picking y Traslados: Consultar, Separar». */
function porModulo(permisos: string[]) {
  const tiene = new Set(permisos);
  return PERMISOS_POR_MODULO
    .map(({ modulo, permisos: acciones }) => ({ modulo, acciones: acciones.filter((a) => tiene.has(a.permiso)).map((a) => a.accion) }))
    .filter((g) => g.acciones.length > 0);
}

export default async function PermisosPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const vista = VISTAS.find((v) => v.clave === parametro(params, "vista"))?.clave ?? "personas";
  const [{ personas, historial }, yo] = await Promise.all([cargarPermisos(), getSessionUser()]);
  const pendientes = personas.filter((p) => !p.esAdmin && p.permisos.length === 0);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ADMINISTRACIÓN <span>·</span> PERMISOS</span>
          <h1>Permisos de la plataforma</h1>
          <p>Solo ingresan cuentas @firplak.com. A cada persona se le dan permisos por módulo y acción; los administradores tienen todo. Cada cambio exige un motivo y queda en el historial.</p>
        </div>
        <div className="billing-heading-actions">
          <EditarPersona />
        </div>
      </header>

      <section className="billing-metrics-grid" aria-label="Resumen de permisos">
        <MetricCard icon={Users} label="Personas" value={formatNumber(personas.length)} detail="Ingresaron o tienen permisos" />
        <MetricCard icon={ShieldCheck} label="Administradores" value={formatNumber(personas.filter((p) => p.esAdmin).length)} detail="Ven y administran todo" />
        <MetricCard icon={KeyRound} label="Permisos dados" value={formatNumber(personas.reduce((n, p) => n + p.permisos.length, 0))} detail={`De ${formatNumber(CATALOGO_PERMISOS.length)} acciones en ${formatNumber(PERMISOS_POR_MODULO.length)} módulos`} />
        <MetricCard icon={Users} label="Sin acceso" value={formatNumber(pendientes.length)} detail="Ingresaron pero no tienen permisos" />
      </section>

      <nav className="admin-pestanas" aria-label="Vistas de permisos">
        {VISTAS.map(({ clave, etiqueta, icon: Icon }) => (
          <Link key={clave} href={`/admin/permisos?vista=${clave}`} className={`datos-chip ${vista === clave ? "activo" : ""}`} aria-current={vista === clave ? "page" : undefined}>
            <Icon size={15} aria-hidden="true" /> {etiqueta}
          </Link>
        ))}
      </nav>

      {vista === "personas" && (
        <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-personas">
          <div className="billing-table-heading"><div><h2 id="titulo-personas">Personas</h2><p>Las que no tienen permisos solo ven el inicio con el aviso de pedir acceso.</p></div></div>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Personas, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla">
              <thead><tr><th scope="col">Persona</th><th scope="col">Permisos por módulo</th><th scope="col">Último ingreso</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {personas.map((p) => (
                  <tr key={p.email}>
                    <td><strong>{p.nombre ?? p.email}</strong><small>{p.email}</small></td>
                    <td>
                      <span className="admin-chips">
                        {p.esAdmin && <span className="form-chip editando">Administrador</span>}
                        {!p.esAdmin && porModulo(p.permisos).map((g) => <span key={g.modulo} className="form-chip">{g.modulo}: {g.acciones.join(", ")}</span>)}
                        {!p.esAdmin && p.permisos.length === 0 && <span className="form-chip error">Sin acceso</span>}
                      </span>
                    </td>
                    <td>{p.ultimoIngreso ? formatDateTime(p.ultimoIngreso) : <span className="modulo-sin-marca">No ha ingresado</span>}</td>
                    <td><EditarPersona email={p.email} nombre={p.nombre} permisos={p.permisos} esAdmin={p.esAdmin} esUnoMismo={p.email === yo?.email} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {vista === "historial" && (
        <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-historial">
          <div className="billing-table-heading"><div><h2 id="titulo-historial">Historial de cambios</h2><p>Últimos {formatNumber(historial.length)} cambios. «sql» indica un cambio hecho directamente en la base.</p></div></div>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Historial de permisos, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Cambio</th><th scope="col">Motivo</th><th scope="col">Hecho por</th></tr></thead>
              <tbody>
                {historial.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.fecha)}</td>
                    <td className="vab-celda-texto">
                      <strong>{ACCION_TEXTO[h.accion] ?? h.accion}{h.perfilNombre ? ` ${h.perfilNombre}` : ""}</strong>
                      {h.email && <small>{h.email}</small>}
                      {h.permiso && <small>{etiquetaPermiso.get(h.permiso) ?? h.permiso}</small>}
                      {h.detalle && <small>{h.detalle}</small>}
                      {h.afectados?.length ? <small>Afectó a {h.afectados.length} {h.afectados.length === 1 ? "persona" : "personas"}</small> : null}
                    </td>
                    <td className="vab-celda-texto">{h.motivo ?? <span className="modulo-sin-marca">—</span>}</td>
                    <td>{h.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
