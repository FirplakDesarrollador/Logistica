import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, Clock3, History, Info, Signature } from "lucide-react";
import { AnularPicking } from "@/components/picking-traslados/AccionesPicking";
import ChipLista from "@/components/picking-traslados/ChipLista";
import ConfirmarSeparado, { type GrupoSeparar } from "@/components/picking-traslados/ConfirmarSeparado";
import TablaPicking from "@/components/picking-traslados/TablaPicking";
import VerificarSap from "@/components/picking-traslados/VerificarSap";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { formatDateTime, formatNumber } from "@/lib/format";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { consolidarPorPasillo } from "@/lib/picking-traslados/consolidar";
import { entregaDePicking, leerPicking, leerUbicaciones } from "@/lib/picking-traslados/datos";
import { RUTA_PICKING, TITULO_PICKING, type LineaPicking } from "@/lib/picking-traslados/types";

// Las acciones de esta página escriben en SAP; con conexiones lentas pueden tardar varios minutos.
export const maxDuration = 300;

export const metadata = { title: `Picking · ${TITULO_PICKING} | Logística Firplak` };

const OPERACION: Record<string, string> = {
  "picklist.crear": "Crear lista de picking",
  "picklist.efectuar": "Efectuar picking",
  "transferencia.crear": "Crear transferencia de stock",
  "tasa.pruebas": "Cargar tasa del dólar (pruebas)",
};
const ESTADO_ESCRITURA = { ok: "Hecho en SAP", error: "SAP lo rechazó", pendiente: "Sin confirmar" } as const;

export default async function DetallePickingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const listaId = Number(id);
  if (!Number.isInteger(listaId) || listaId <= 0) notFound();
  const [picking, ubicaciones, acceso, entregaId] = await Promise.all([leerPicking(listaId), leerUbicaciones(), obtenerAcceso(), entregaDePicking(listaId)]);
  if (!picking) notFound();

  const escritura = escrituraPermitida();
  const puedeSeparar = puede(acceso, "picking-traslados.separar") && escritura.permitida && escritura.compania === picking.compania;
  const puedeEntregar = puede(acceso, "picking-traslados.entregar") && escritura.permitida && escritura.compania === picking.compania;
  const puedeAnular = puedeSeparar && !entregaId && (picking.estado === "generada" || picking.estado === "separada");

  const lineas: LineaPicking[] = picking.lineasDetalle.map((l) => ({
    solicitudEntry: l.solicitudEntry, solicitudNum: l.solicitudNum, linea: l.linea, itemCode: l.itemCode, descripcion: l.descripcion,
    cantidad: l.solicitada, pendiente: l.solicitada, desde: l.desde, hacia: l.hacia, unidad: l.unidad,
    pasillo: l.pasillo, pesado: l.pesado, alerta: l.alerta,
  }));
  const grupos = consolidarPorPasillo(lineas, ubicaciones);
  // Artículos liberados por menos de lo pendiente (no había stock suficiente al generar).
  const cortos = new Map<string, { pendiente: number; hay: number }>();
  for (const l of picking.lineasDetalle) {
    if (l.pendienteSap === null || l.pendienteSap <= l.solicitada) continue;
    const k = `${l.itemCode}|${l.unidad}`;
    const c = cortos.get(k) ?? { pendiente: 0, hay: 0 };
    cortos.set(k, { pendiente: Math.round((c.pendiente + l.pendienteSap) * 1e6) / 1e6, hay: Math.round((c.hay + l.solicitada) * 1e6) / 1e6 });
  }
  const separado = new Map<string, number>();
  if (picking.estado !== "generada") {
    for (const l of picking.lineasDetalle) {
      const k = `${l.itemCode}|${l.unidad}`;
      separado.set(k, (separado.get(k) ?? 0) + (l.separada ?? 0));
    }
  }
  const gruposSeparar: GrupoSeparar[] = grupos.map((g) => ({
    titulo: g.pasillo ? (/^\d+$/.test(g.pasillo) ? `Pasillo ${g.pasillo}` : g.pasillo) : "Sin pasillo",
    detalle: g.pasillo && !/^\d+$/.test(g.pasillo) ? g.significado : null,
    alerta: g.alerta,
    articulos: g.articulos.map((a) => ({
      clave: `${a.itemCode}|${a.unidad}`, itemCode: a.itemCode, descripcion: a.descripcion, unidad: a.unidad, cantidad: a.cantidad,
      pesado: a.pesado, alerta: a.alerta, solicitudes: [...new Set(a.lineas.map((l) => l.solicitudNum))].join(", "),
    })),
  }));
  const pendienteSap = picking.estado === "generada" && !picking.sapPicklist;
  const ultimaCrear = [...picking.escrituras].reverse().find((e) => e.operacion === "picklist.crear");

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> PICKING #{picking.id}</span>
          <h1>Picking #{picking.id} <ChipLista estado={picking.estado} /></h1>
          <p>
            Solicitudes {picking.solicitudes.join(", ")} · {picking.almacenes.join(" · ")} · {formatNumber(picking.lineas)} líneas ·
            {" "}{picking.sapPicklist ? `Lista ${picking.sapPicklist} en SAP (${picking.compania})` : `Sin lista en SAP (${picking.compania})`}
          </p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA_PICKING}/picking`}><ArrowLeft size={16} aria-hidden="true" /> Pickings</Link>
          {entregaId && <Link className="billing-secondary-button" href={`${RUTA_PICKING}/historial/${entregaId}`}><History size={16} aria-hidden="true" /> Ver entrega</Link>}
          {!entregaId && picking.estado === "separada" && puedeEntregar && (
            <Link className="billing-primary-button" href={`${RUTA_PICKING}/picking/${picking.id}/entrega`}><Signature size={16} aria-hidden="true" /> Registrar entrega</Link>
          )}
        </div>
      </header>

      {pendienteSap && (
        <section className="billing-panel pk-pendiente" aria-labelledby="titulo-pendiente">
          <div className="billing-alert" role="status">
            <Clock3 size={18} aria-hidden="true" />
            <span>
              <strong id="titulo-pendiente">SAP no confirmó la lista de picking.</strong> Puede que la haya creado y la respuesta se perdiera.
              «Verificar en SAP» la busca y la enlaza; si no existe, la crea. Así no queda duplicada.
              {ultimaCrear?.error ? <small> Último mensaje: {ultimaCrear.error}</small> : null}
            </span>
          </div>
          {puedeSeparar && <VerificarSap listaId={picking.id} />}
        </section>
      )}

      <section className="billing-panel" aria-labelledby="titulo-hoja">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-hoja">{picking.estado === "generada" ? "Por separar" : "Hoja de picking"}</h2>
            <p>
              Generado {formatDateTime(picking.creadoEl)} por {picking.creadoPor}
              {picking.separadoEl ? ` · Separado ${formatDateTime(picking.separadoEl)} por ${picking.separadoPor}` : ""}
            </p>
          </div>
        </div>
        {picking.estado === "generada" && picking.sapPicklist && puedeSeparar ? (
          <>
            <p className="pk-ayuda"><Info size={15} aria-hidden="true" /> Escribe lo que realmente se separó de cada artículo. Si no se encontró, pon 0: lo que falte sigue pendiente en la solicitud de SAP.</p>
            <ConfirmarSeparado listaId={picking.id} sapLista={picking.sapPicklist} grupos={gruposSeparar} />
          </>
        ) : (
          <TablaPicking grupos={grupos} separado={picking.estado === "generada" ? undefined : separado} cortos={cortos} />
        )}
      </section>

      {puedeAnular && (
        <section className="billing-panel pk-anular" aria-label="Anular picking">
          <p className="pk-ayuda"><Info size={15} aria-hidden="true" /> Si este picking no se va a terminar, anúlalo para liberar las líneas de las solicitudes.</p>
          <AnularPicking listaId={picking.id} sapLista={picking.sapPicklist} />
        </section>
      )}

      <section className="billing-panel" aria-labelledby="titulo-sap">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-sap">Escrituras en SAP</h2>
            <p>Cada paso que la app hizo en SAP para este picking.</p>
          </div>
        </div>
        {picking.escrituras.length === 0 ? (
          <p className="modulo-sin-marca">Sin escrituras.</p>
        ) : (
          <ul className="pk-escrituras">
            {picking.escrituras.map((e, i) => (
              <li key={i} className={e.estado}>
                {e.estado === "error" ? <CircleAlert size={15} aria-hidden="true" /> : null}
                <strong>{OPERACION[e.operacion] ?? e.operacion}</strong>
                <span>{ESTADO_ESCRITURA[e.estado]}{e.sapDocEntry ? ` · documento ${e.sapDocNum ?? e.sapDocEntry}` : ""}</span>
                <small>{formatDateTime(e.creadoEl)} · {e.solicitadoPor}{e.error ? ` · ${e.error}` : ""}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
