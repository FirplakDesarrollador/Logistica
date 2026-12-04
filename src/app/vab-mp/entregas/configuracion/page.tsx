import { SinAcceso } from "@/components/ModuloShell";
import { EjecutarAhora } from "@/components/entregas/AccionesPanel";
import FormConfig from "@/components/entregas/FormConfig";
import { tienePermiso } from "@/lib/auth/acceso";
import { leerConfig } from "@/lib/entregas/datos";
import { TITULO_ENTREGAS } from "@/lib/entregas/types";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: `Configuración · ${TITULO_ENTREGAS} | Logística Firplak` };

type Ejecucion = { id: number; origen: string; inicio: string; fin: string | null; estado: string; resumen: Record<string, unknown> | null; error: string | null };

const RESUMEN_TEXTO: Record<string, string> = {
  solicitudesCreadas: "solicitudes creadas", lineasSolicitadas: "líneas", correosEnviados: "correos enviados", recordatoriosEnviados: "recordatorios",
  correosConError: "correos con error", lineasActualizadas: "líneas actualizadas desde SAP", lineasSinCorreoDelProveedor: "líneas sin correo del proveedor",
  sinFechaDeEntrega: "líneas sin fecha de entrega", solicitudesConError: "solicitudes con error", correos: "correos",
};
const resumenTexto = (r: Record<string, unknown> | null) =>
  Object.entries(r ?? {}).filter(([k]) => k !== "cargaSap" && k !== "motivo").map(([k, v]) => {
    if (k.startsWith("a_")) return `${v} a «${k.slice(2).replace(/_/g, " ")}»`;
    return typeof v === "number" ? `${v} ${RESUMEN_TEXTO[k] ?? k}` : `${RESUMEN_TEXTO[k] ?? k}: ${v}`;
  }).join(" · ") || "Sin cambios";

export default async function ConfiguracionPage() {
  if (!(await tienePermiso("entregas.configurar"))) return <SinAcceso />;
  const db = await createClient();
  const [config, ejecuciones] = await Promise.all([
    leerConfig(db),
    db.from("entregas_ejecuciones").select("id, origen, inicio, fin, estado, resumen, error").order("inicio", { ascending: false }).limit(15).then((r) => (r.data ?? []) as Ejecucion[]),
  ]);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ENTREGAS <span>·</span> CONFIGURACIÓN</span>
          <h1>Configuración del seguimiento</h1>
          <p>Buzones, reglas de envío y modo de pruebas. El motor corre cada hora entre las 7:00 y las 18:00; las solicitudes salen desde la hora de envío. Última modificación: {config.actualizado_por} el {formatDateTime(config.actualizado_el)}.</p>
        </div>
      </header>

      <section className="billing-panel" aria-labelledby="titulo-config">
        <div className="billing-panel-heading"><div><span className="billing-panel-kicker">PARÁMETROS</span><h2 id="titulo-config">Parámetros</h2></div></div>
        <FormConfig config={config} editable />
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-ejecuciones">
        <div className="billing-table-heading">
          <div><h2 id="titulo-ejecuciones">Ejecuciones del motor</h2><p>Las 15 más recientes. «Ejecutar ahora» no espera la hora de envío.</p></div>
          <div className="billing-table-actions"><EjecutarAhora /></div>
        </div>
        {ejecuciones.length === 0 ? <p className="modulo-nota">Todavía no hay ejecuciones.</p> : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Ejecuciones del motor, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla vab-tabla">
              <thead><tr><th scope="col">Inicio</th><th scope="col">Origen</th><th scope="col">Estado</th><th scope="col">Resumen</th></tr></thead>
              <tbody>
                {ejecuciones.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDateTime(e.inicio)}{e.fin ? <small>{Math.max(0, Math.round((Date.parse(e.fin) - Date.parse(e.inicio)) / 1000))} s</small> : null}</td>
                    <td>{e.origen === "cron" ? "Programada" : "Manual"}</td>
                    <td><span className={`entregas-estado ${e.estado === "ok" ? "verde" : e.estado === "error" ? "rojo" : e.estado === "corriendo" ? "amarillo" : "gris"}`}>{e.estado === "ok" ? "Correcta" : e.estado === "error" ? "Error" : e.estado === "corriendo" ? "En curso" : "Omitida"}</span></td>
                    <td className="vab-celda-texto">{e.error ? `${e.error} · ` : ""}{resumenTexto(e.resumen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
