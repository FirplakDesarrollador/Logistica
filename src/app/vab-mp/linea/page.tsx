import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { tienePermiso } from "@/lib/auth/acceso";
import ChipEstado from "@/components/vab-mp/ChipEstado";
import EditarCorreos from "@/components/vab-mp/EditarCorreos";
import EstadoManualPanel from "@/components/vab-mp/EstadoManualPanel";
import { parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatCurrency, formatDateLong, formatDateTime, formatNumber } from "@/lib/format";
import { leerHistorialLinea } from "@/lib/vab-mp/api";
import { cargarVisor } from "@/lib/vab-mp/datos";
import { claveLinea, leerEdicionesDe, TABLAS } from "@/lib/vab-mp/ediciones";
import { RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

export const metadata = { title: `Línea de OC · ${TITULO_MODULO} | Logística Firplak` };

// Nombres de negocio de los campos que cambian entre versiones de SAP.
const CAMPOS: Record<string, string> = {
  orderStatus: "Estado de la OC", lineStatus: "Estado de la línea", postingDate: "Fecha de contabilización", orderDueDate: "Fecha de entrega de la OC",
  lineDueDate: "Fecha de entrega", itemCode: "Artículo", itemDescription: "Descripción", quantity: "Cantidad", conversionFactor: "Factor de conversión",
  received: "Recibido", pending: "Pendiente", warehouse: "Almacén", unitPrice: "Precio", lineTotal: "Total", orderCloseDate: "Cierre de la OC",
  lineCloseDate: "Cierre de la línea", commitmentTime: "Hora de compromiso", goodsReceiptDate: "Recepción de mercancía", supplierCode: "Proveedor",
  supplierName: "Nombre del proveedor", contactCode: "Contacto", contactName: "Nombre del contacto", contactEmail: "Correo del contacto",
  supplierEmail: "Correo del proveedor", supplierContactEmails: "Correos de contactos",
};

const fecha = (valor: string | null) => (valor ? formatDateLong(valor) : "—");
const num = (valor: number | null) => (valor === null ? "—" : formatNumber(valor));

export default async function LineaPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const docEntry = Number(parametro(params, "doc"));
  const lineNum = Number(parametro(params, "linea"));
  if (!Number.isInteger(docEntry) || !Number.isInteger(lineNum)) notFound();

  const [visor, puedeEditar] = await Promise.all([cargarVisor(), tienePermiso("vab-mp.editar")]);
  const l = visor.porLinea.get(claveLinea(docEntry, lineNum));
  if (!l) notFound();
  const [versiones, ediciones] = await Promise.all([leerHistorialLinea(docEntry, lineNum), leerEdicionesDe(TABLAS.estadoManual, claveLinea(docEntry, lineNum))]);
  const proveedor = visor.proveedores.get(l.supplierCode);
  const contacto = l.contactCode !== null ? visor.contactos.get(l.contactCode) : undefined;

  const datos: [string, string][] = [
    ["Proveedor", `${l.proveedorNombre} (${l.supplierCode})`],
    ["Artículo", `${l.itemDescription} (${l.itemCode})`],
    ["Almacén", l.warehouse || "—"],
    ["Cantidad", num(l.quantity)],
    ["Recibido", num(l.received)],
    ["Pendiente", num(l.pending)],
    ["Factor de conversión", num(l.conversionFactor)],
    ["Precio por unidad", l.unitPrice === null ? "—" : formatCurrency(l.unitPrice)],
    ["Total", l.lineTotal === null ? "—" : formatCurrency(l.lineTotal)],
    ["Fecha de contabilización", fecha(l.postingDate)],
    ["Fecha de entrega de la línea", fecha(l.lineDueDate)],
    ["Fecha de entrega de la OC", fecha(l.orderDueDate)],
    ["Cierre de la línea (última entrada)", fecha(l.lineCloseDate)],
    ["Cierre de la OC", fecha(l.orderCloseDate)],
    ["Hora de compromiso", l.commitmentTime ?? "—"],
    ["Recepción de mercancía", l.goodsReceiptDate ? formatDateTime(l.goodsReceiptDate) : "—"],
    ["Estado en SAP", `OC ${l.orderStatus.toLowerCase()} · línea ${l.lineStatus.toLowerCase()}`],
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ABASTECIMIENTO DE MP <span>·</span> LÍNEA DE OC</span>
          <h1>OC {l.orderNumber} · línea {l.lineNumber}</h1>
          <p>{l.itemDescription} · {l.proveedorNombre}</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA}/visor`}><ArrowLeft size={16} aria-hidden="true" /> Volver al visor</Link>
        </div>
      </header>

      <div className="modulo-graficos">
        <section className="billing-panel" aria-labelledby="titulo-estado">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">ESTADO</span>
              <h2 id="titulo-estado">Estado de la línea</h2>
            </div>
            <ChipEstado estado={l.estado} manual={Boolean(l.manual)} />
          </div>
          <p className="modulo-nota">
            Calculado desde SAP: <strong>{l.estadoCalculado}</strong>.
            {l.manual ? <> Fijado a mano en <strong>{l.manual.estado}</strong> por {l.manual.actualizadoPor} el {formatDateTime(l.manual.actualizado)}. Motivo: «{l.manual.motivo}».</> : " No tiene estado manual."}
          </p>
          {puedeEditar && <EstadoManualPanel docEntry={l.docEntry} lineNum={l.lineNum} estadoCalculado={l.estadoCalculado} manual={l.manual ? { estado: l.manual.estado, motivo: l.manual.motivo } : null} />}
        </section>

        <section className="billing-panel" aria-labelledby="titulo-datos">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">SAP</span>
              <h2 id="titulo-datos">Datos de la línea</h2>
            </div>
          </div>
          <dl className="vab-datos">
            {datos.map(([etiqueta, valor]) => <div key={etiqueta}><dt>{etiqueta}</dt><dd>{valor}</dd></div>)}
          </dl>
        </section>
      </div>

      <section className="billing-panel" aria-labelledby="titulo-correos">
        <div className="billing-panel-heading">
          <div>
            <span className="billing-panel-kicker">CONTACTO</span>
            <h2 id="titulo-correos">Correos</h2>
          </div>
        </div>
        <dl className="vab-datos">
          <div><dt>Correo principal del proveedor</dt><dd>{proveedor?.correoPrincipal.valor ?? "—"}{proveedor?.correoPrincipal.editado ? <small> (editado)</small> : null}</dd></div>
          <div><dt>Correos de contactos del proveedor</dt><dd>{proveedor?.correosContactos.valor ?? "—"}{proveedor?.correosContactos.editado ? <small> (editado)</small> : null}</dd></div>
          <div><dt>Contacto de la OC</dt><dd>{contacto ? `${contacto.nombre ?? "Sin nombre"} · ${contacto.correo.valor ?? "sin correo"}` : "—"}{contacto?.correo.editado ? <small> (editado)</small> : null}</dd></div>
        </dl>
        <div className="vab-acciones-correo">
          {puedeEditar && proveedor && <EditarCorreos tipo="proveedor" codigo={proveedor.codigo} nombre={proveedor.nombre} correoPrincipal={proveedor.correoPrincipal.valor} correosContactos={proveedor.correosContactos.valor} sapPrincipal={proveedor.correoPrincipal.sap} sapContactos={proveedor.correosContactos.sap} />}
          {puedeEditar && contacto && <EditarCorreos tipo="contacto" codigo={contacto.codigo} nombre={contacto.nombre ?? String(contacto.codigo)} correo={contacto.correo.valor} sapCorreo={contacto.correo.sap} />}
        </div>
      </section>

      <div className="modulo-graficos">
        <section className="billing-panel" aria-labelledby="titulo-versiones">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">HISTORIAL DE SAP</span>
              <h2 id="titulo-versiones">Cambios en SAP</h2>
            </div>
            <span className="billing-period-caption">{formatNumber(versiones.length)} {versiones.length === 1 ? "versión" : "versiones"}</span>
          </div>
          <ol className="vab-linea-tiempo">
            {versiones.map((v) => (
              <li key={v.validFrom}>
                <strong>{v.changeType === "ALTA" ? "Primera carga" : "Cambió en SAP"} · {formatDateTime(v.validFrom)}</strong>
                <span>Estado calculado: {v.state} · recibido {num(v.received)} de {num(v.quantity)}{v.lineCloseDate ? ` · cierre ${formatDateLong(v.lineCloseDate)}` : ""}</span>
                {v.changedFields.length ? <span>Cambió: {v.changedFields.map((c) => CAMPOS[c] ?? c).join(", ")}</span> : null}
              </li>
            ))}
          </ol>
        </section>

        <section className="billing-panel" aria-labelledby="titulo-ediciones">
          <div className="billing-panel-heading">
            <div>
              <span className="billing-panel-kicker">HISTORIAL DE EDICIONES</span>
              <h2 id="titulo-ediciones">Cambios de estado a mano</h2>
            </div>
            <span className="billing-period-caption">{formatNumber(ediciones.length)}</span>
          </div>
          {ediciones.length ? (
            <ol className="vab-linea-tiempo">
              {ediciones.map((e) => (
                <li key={e.id}>
                  <strong>{e.accion === "QUITAR" ? "Volvió a automático" : e.accion === "FIJAR" ? `Fijado en ${e.valorNuevo}` : `De ${e.valorAnterior} a ${e.valorNuevo}`} · {formatDateTime(e.fecha)}</strong>
                  <span>{e.usuario}{e.motivo ? ` · «${e.motivo}»` : ""}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="modulo-nota">Nadie ha cambiado el estado de esta línea.</p>
          )}
        </section>
      </div>
    </>
  );
}
