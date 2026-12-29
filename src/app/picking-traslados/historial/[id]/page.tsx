import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, CircleCheck, Clock3 } from "lucide-react";
import { ReintentarTransferencias } from "@/components/picking-traslados/AccionesPicking";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { formatDateTime, formatNumber } from "@/lib/format";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { leerEntrega } from "@/lib/picking-traslados/datos";
import { descifrarFirma, desdeBytea } from "@/lib/picking-traslados/firma";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

// Las acciones de esta página escriben en SAP; con conexiones lentas pueden tardar varios minutos.
export const maxDuration = 300;

export const metadata = { title: `Entrega · ${TITULO_PICKING} | Logística Firplak` };

const ESTADO = { ok: "Creada", error: "SAP la rechazó", pendiente: "Sin confirmar" } as const;

export default async function DetalleEntregaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const entregaId = Number(id);
  if (!Number.isInteger(entregaId) || entregaId <= 0) notFound();
  const [entrega, acceso] = await Promise.all([leerEntrega(entregaId), obtenerAcceso()]);
  if (!entrega) notFound();

  // La firma se descifra en el servidor solo para mostrarla; nunca se guarda en claro.
  let firma: string | null = null;
  try {
    firma = `data:image/png;base64,${descifrarFirma(desdeBytea(entrega.firmaCifrada)).toString("base64")}`;
  } catch (e) {
    console.error("No se pudo descifrar la firma de la entrega", entregaId, e instanceof Error ? e.message : e);
  }
  const pendientes = entrega.transferencias.filter((t) => t.estado !== "ok");
  const escritura = escrituraPermitida();
  const puedeReintentar = pendientes.length > 0 && puede(acceso, "picking-traslados.entregar") && escritura.permitida && escritura.compania === entrega.compania;
  const lineas = entrega.lineas.filter((l) => (l.entregada ?? 0) > 0 || (l.separada ?? 0) > 0);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> ENTREGA #{entrega.id}</span>
          <h1>Entrega #{entrega.id}</h1>
          <p>{formatDateTime(entrega.creadoEl)} · Picking <Link className="modulo-orden-link" href={`${RUTA_PICKING}/picking/${entrega.listaId}`}>#{entrega.listaId}</Link> · {entrega.almacenes.join(" · ")} · {entrega.compania}</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA_PICKING}/historial`}><ArrowLeft size={16} aria-hidden="true" /> Historial</Link>
        </div>
      </header>

      <div className="pk-entrega-grid">
        <section className="billing-panel" aria-labelledby="titulo-quien">
          <h2 id="titulo-quien">Quién recibió</h2>
          <dl className="pk-datos">
            <div><dt>Recibió</dt><dd>{entrega.recibeNombre}</dd></div>
            <div><dt>Cargo</dt><dd>{entrega.recibeCargo ?? "—"}</dd></div>
            <div><dt>Área · planta</dt><dd>{[entrega.recibeArea, entrega.recibePlanta].filter(Boolean).join(" · ") || "—"}</dd></div>
            <div><dt>Entregó</dt><dd>{entrega.entregaEmail}</dd></div>
            {entrega.observaciones && <div><dt>Observaciones</dt><dd>{entrega.observaciones}</dd></div>}
          </dl>
          <h3 className="pk-subtitulo">Firma</h3>
          {firma
            // eslint-disable-next-line @next/next/no-img-element -- data URL descifrada en el servidor
            ? <img className="pk-firma-imagen" src={firma} alt={`Firma de ${entrega.recibeNombre}`} />
            : <p className="pk-alerta"><CircleAlert size={14} aria-hidden="true" /> No se pudo descifrar la firma (revisa FIRMAS_CLAVE).</p>}
        </section>

        <section className="billing-panel" aria-labelledby="titulo-transferencias">
          <h2 id="titulo-transferencias">Transferencias en SAP</h2>
          <ul className="pk-escrituras">
            {entrega.transferencias.map((t) => (
              <li key={t.solicitud} className={t.estado}>
                <strong>{t.estado === "ok" ? <CircleCheck size={14} aria-hidden="true" /> : t.estado === "error" ? <CircleAlert size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />} Solicitud {t.solicitud}</strong>
                <span>{ESTADO[t.estado]}{t.docNum ? ` · transferencia ${t.docNum}` : ""}</span>
                {t.error && <small>{t.error}</small>}
              </li>
            ))}
            {entrega.transferencias.length === 0 && <li className="pendiente"><span>Sin transferencias registradas.</span></li>}
          </ul>
          {puedeReintentar && <ReintentarTransferencias entregaId={entrega.id} />}
        </section>
      </div>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-entregado">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-entregado">Lo entregado</h2>
            <p>{formatNumber(entrega.articulos)} artículos de las solicitudes {entrega.solicitudes.join(", ")}.</p>
          </div>
        </div>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Líneas entregadas, desplazable horizontalmente">
          <table className="billing-data-table modulo-tabla pk-tabla">
            <thead>
              <tr>
                <th scope="col">Solicitud · línea</th>
                <th scope="col">Artículo</th>
                <th scope="col" className="num">Solicitado</th>
                <th scope="col" className="num">Separado</th>
                <th scope="col" className="num">Entregado</th>
                <th scope="col">Unidad</th>
                <th scope="col">Desde → hacia</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.id}>
                  <td>{l.solicitudNum}<small>Línea {l.linea}</small></td>
                  <td className="pk-articulo">{l.descripcion || l.itemCode}<small>{l.itemCode}</small></td>
                  <td className="num">{formatNumber(l.solicitada)}</td>
                  <td className="num">{l.separada === null ? "—" : formatNumber(l.separada)}</td>
                  <td className={`num${(l.entregada ?? 0) < (l.separada ?? 0) ? " pk-faltante" : ""}`}><strong>{l.entregada === null ? "—" : formatNumber(l.entregada)}</strong></td>
                  <td>{l.unidad || "—"}</td>
                  <td className="pk-ruta">{l.desde} → {l.hacia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
