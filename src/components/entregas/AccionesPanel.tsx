"use client";

import { useActionState, useState } from "react";
import { CalendarCheck2, CalendarX2, CircleAlert, CircleCheck, LoaderCircle, Play, Save, Send, Timer } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { decidirReprogramacion, ejecutarAhora, guardarProveedor, reenviarSolicitud, type EstadoAccion } from "@/app/vab-mp/entregas/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

function Resultado({ r }: { r: EstadoAccion }) {
  if (r.estado === "ok") return <p className="form-aviso exito" role="status"><CircleCheck size={16} aria-hidden="true" /><span>{r.mensaje}</span></p>;
  if (r.estado === "error") return <p className="form-aviso error" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{r.mensaje}</span></p>;
  return null;
}

const Giro = () => <LoaderCircle size={16} className="billing-spin" aria-hidden="true" />;

/** Compras aprueba o rechaza la nueva fecha propuesta. */
export function DecidirReprogramacion({ id }: { id: string }) {
  const [decision, setDecision] = useState<"aprobar" | "rechazar" | null>(null);
  const [r, accion, enviando] = useActionState(async (p: EstadoAccion, f: FormData) => {
    const res = await decidirReprogramacion(p, f);
    if (res.estado === "ok") setDecision(null);
    return res;
  }, INICIAL);
  return (
    <div className="entregas-acciones">
      <div className="entregas-botones">
        <button type="button" className="billing-primary-button" onClick={() => setDecision("aprobar")}><CalendarCheck2 size={16} aria-hidden="true" /> Aprobar nueva fecha</button>
        <button type="button" className="billing-secondary-button" onClick={() => setDecision("rechazar")}><CalendarX2 size={16} aria-hidden="true" /> Rechazar</button>
      </div>
      <Resultado r={r} />
      <Dialogo
        abierto={decision !== null}
        onCerrar={() => { if (!enviando) setDecision(null); }}
        titulo={decision === "aprobar" ? "Aprobar la nueva fecha" : "Rechazar la reprogramación"}
        descripcion={<p>{decision === "aprobar" ? "La nueva fecha queda como fecha de entrega en la plataforma (SAP no cambia). Se crea o actualiza el evento de Almacén MP." : "Se mantiene la fecha programada en la orden de compra. Se avisa a Almacén MP."}</p>}
      >
        <form action={accion} className="dialogo-formulario">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="decision" value={decision ?? ""} />
          <Campo id={`comentario-${id}`} etiqueta="Comentario" obligatorio={decision === "rechazar"} ayuda={decision === "rechazar" ? "Explica por qué se rechaza." : "Opcional."}>
            {(p) => <textarea {...p} name="comentario" rows={3} maxLength={1000} required={decision === "rechazar"} />}
          </Campo>
          {r.estado === "error" && <Resultado r={r} />}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setDecision(null)} disabled={enviando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>{enviando ? <Giro /> : null}{enviando ? "Guardando…" : decision === "aprobar" ? "Aprobar" : "Rechazar"}</button>
          </div>
        </form>
      </Dialogo>
    </div>
  );
}

/** Reenvío manual al proveedor con un enlace nuevo. */
export function ReenviarSolicitud({ id }: { id: string }) {
  const [r, accion, enviando] = useActionState(reenviarSolicitud, INICIAL);
  return (
    <form action={accion} className="entregas-acciones">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="billing-secondary-button" disabled={enviando}>{enviando ? <Giro /> : <Send size={16} aria-hidden="true" />} {enviando ? "Enviando…" : "Reenviar al proveedor"}</button>
      <Resultado r={r} />
    </form>
  );
}

/** Edición de los tiempos de un proveedor. */
export function EditarTiempos({ id, nombre, codigo, leadTime, aviso, activo, observacion }: {
  id: number; nombre: string; codigo: string | null; leadTime: number | null; aviso: number | null; activo: boolean; observacion: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const [r, accion, enviando] = useActionState(async (p: EstadoAccion, f: FormData) => {
    const res = await guardarProveedor(p, f);
    if (res.estado === "ok") setAbierto(false);
    return res;
  }, INICIAL);
  return (
    <>
      <button type="button" className="billing-secondary-button small" onClick={() => setAbierto(true)} aria-label={`Editar tiempos de ${nombre}`}><Timer size={15} aria-hidden="true" /> Editar</button>
      {r.estado === "ok" && <span className="vab-guardado" role="status">{r.mensaje}</span>}
      <Dialogo abierto={abierto} onCerrar={() => { if (!enviando) setAbierto(false); }} titulo={`Tiempos de ${nombre}`}
        descripcion={<p>El aviso al proveedor sale el día de entrega menos el tiempo de aviso. El cambio queda en el historial.</p>}>
        <form action={accion} className="dialogo-formulario">
          <input type="hidden" name="id" value={id} />
          <Campo id={`lead-${id}`} etiqueta="Lead time (días)" ayuda="Se usa para estimar la fecha si la OC no la tiene (si está activado en la configuración).">
            {(p) => <input {...p} name="leadTime" type="number" min={0} max={365} step={1} defaultValue={leadTime ?? ""} />}
          </Campo>
          <Campo id={`aviso-${id}`} etiqueta="Tiempo de aviso (días)" ayuda="Cuántos días antes de la fecha de entrega se pide la confirmación.">
            {(p) => <input {...p} name="aviso" type="number" min={0} max={120} step={1} defaultValue={aviso ?? ""} />}
          </Campo>
          <label className="form-casilla">
            <input type="checkbox" name="activo" value="si" defaultChecked={activo} disabled={!codigo} />
            <span><strong>Enviar notificaciones a este proveedor</strong><small>{codigo ? "Requiere lead time y tiempo de aviso." : "No tiene código de SAP: no se puede activar."}</small></span>
          </label>
          <Campo id={`obs-${id}`} etiqueta="Observación" ayuda="Opcional.">
            {(p) => <textarea {...p} name="observacion" rows={2} maxLength={500} defaultValue={observacion ?? ""} />}
          </Campo>
          {r.estado === "error" && <Resultado r={r} />}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>{enviando ? <Giro /> : <Save size={16} aria-hidden="true" />}{enviando ? "Guardando…" : "Guardar"}</button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

/** Ejecuta el motor a mano. */
export function EjecutarAhora() {
  const [r, accion, enviando] = useActionState(ejecutarAhora, INICIAL);
  return (
    <form action={accion} className="entregas-acciones">
      <button type="submit" className="billing-primary-button" disabled={enviando}>{enviando ? <Giro /> : <Play size={16} aria-hidden="true" />} {enviando ? "Ejecutando…" : "Ejecutar ahora"}</button>
      <Resultado r={r} />
    </form>
  );
}
