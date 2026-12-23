import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { SinAcceso } from "@/components/ModuloShell";
import RegistrarEntrega, { type ArticuloEntrega } from "@/components/picking-traslados/RegistrarEntrega";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { escrituraPermitida } from "@/lib/sap/escritura.ts";
import { entregaDePicking, leerAlmacenPlantas, leerPicking } from "@/lib/picking-traslados/datos";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

// Las acciones de esta página escriben en SAP; con conexiones lentas pueden tardar varios minutos.
export const maxDuration = 300;

export const metadata = { title: `Entrega · ${TITULO_PICKING} | Logística Firplak` };

export default async function EntregaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const listaId = Number(id);
  if (!Number.isInteger(listaId) || listaId <= 0) notFound();
  const acceso = await obtenerAcceso();
  if (!puede(acceso, "picking-traslados.entregar")) return <SinAcceso texto="Para registrar entregas necesitas el permiso «Entregar» de Picking y Traslados." />;

  const [picking, entregaId, almacenPlantas] = await Promise.all([leerPicking(listaId), entregaDePicking(listaId), leerAlmacenPlantas()]);
  if (!picking) notFound();
  if (entregaId) redirect(`${RUTA_PICKING}/historial/${entregaId}`);
  const volver = <Link className="billing-secondary-button" href={`${RUTA_PICKING}/picking/${picking.id}`}><ArrowLeft size={16} aria-hidden="true" /> Picking #{picking.id}</Link>;
  const escritura = escrituraPermitida();

  if (picking.estado !== "separada") {
    return (
      <>
        <header className="billing-heading-row"><div><h1>Entrega del picking #{picking.id}</h1></div><div className="billing-heading-actions">{volver}</div></header>
        <div className="billing-alert" role="status"><Info size={18} aria-hidden="true" /><span>{picking.estado === "generada" ? "Primero hay que confirmar lo separado." : "Este picking ya no está por entregar."}</span></div>
      </>
    );
  }

  // Un renglón por artículo con lo separado (como en la hoja de picking).
  const porArticulo = new Map<string, ArticuloEntrega>();
  for (const l of picking.lineasDetalle) {
    if (!l.separada) continue;
    const clave = `${l.itemCode}|${l.unidad}`;
    const a = porArticulo.get(clave) ?? { clave, itemCode: l.itemCode, descripcion: l.descripcion, unidad: l.unidad, separado: 0, destinos: "" };
    a.separado = Math.round((a.separado + l.separada) * 1e6) / 1e6;
    a.destinos = [...new Set([...a.destinos.split(", ").filter(Boolean), l.hacia])].join(", ");
    porArticulo.set(clave, a);
  }
  const articulos = [...porArticulo.values()].sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  const destinos = [...new Set(picking.lineasDetalle.filter((l) => l.separada).map((l) => l.hacia))];
  const sinPlantas = destinos.filter((d) => !(almacenPlantas.get(d)?.length));
  // Debe servir para todos los destinos: plantas que están en todos (normalmente hay un solo destino).
  const plantas = destinos.length
    ? (almacenPlantas.get(destinos[0]) ?? []).filter((p) => destinos.every((d) => almacenPlantas.get(d)?.includes(p)))
    : [];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">PICKING Y TRASLADOS <span>·</span> ENTREGA</span>
          <h1>Entrega del picking #{picking.id}</h1>
          <p>Solicitudes {picking.solicitudes.join(", ")} · destino {destinos.join(", ")}. Quien recibe elige su nombre, revisa las cantidades y firma en la pantalla.</p>
        </div>
        <div className="billing-heading-actions">{volver}</div>
      </header>

      <section className="billing-panel">
        {!escritura.permitida ? (
          <div className="billing-alert" role="status"><Info size={18} aria-hidden="true" /><span>No se puede registrar la entrega en este entorno. {escritura.motivo}</span></div>
        ) : !sinPlantas.length && !plantas.length ? (
          <div className="billing-alert" role="alert"><Info size={18} aria-hidden="true" /><span>Los destinos {destinos.join(", ")} no comparten ninguna planta, así que nadie puede recibir todo junto. Entrega cada destino en un picking aparte.</span></div>
        ) : (
          <RegistrarEntrega listaId={picking.id} articulos={articulos} plantas={plantas} sinPlantas={sinPlantas} compania={escritura.compania} />
        )}
      </section>
    </>
  );
}
