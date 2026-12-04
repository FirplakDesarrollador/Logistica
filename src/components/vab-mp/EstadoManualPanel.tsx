"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, RotateCcw, Save } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { fijarEstado, volverAutomatico, type EstadoAccion } from "@/app/vab-mp/acciones";
import { ESTADO_DESCRIPCION, ESTADOS, type EstadoVab } from "@/lib/vab-mp/types";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

// Fijar el estado de una línea a mano (motivo obligatorio) o devolverla al estado calculado desde SAP.
export default function EstadoManualPanel({ docEntry, lineNum, estadoCalculado, manual }: {
  docEntry: number;
  lineNum: number;
  estadoCalculado: EstadoVab;
  manual: { estado: EstadoVab; motivo: string } | null;
}) {
  const [estado, setEstado] = useState<EstadoVab>(manual?.estado ?? estadoCalculado);
  const [motivo, setMotivo] = useState(manual?.motivo ?? "");
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, guardar, guardando] = useActionState(fijarEstado, INICIAL);
  const [resultadoAuto, devolver, devolviendo] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    const r = await volverAutomatico(previo, datos);
    if (r.estado === "ok") setConfirmar(false);
    return r;
  }, INICIAL);

  const avisos = [resultado, resultadoAuto].filter((r) => r.estado !== "inicial");
  const ultimo = avisos[avisos.length - 1];

  return (
    <div className="vab-estado-panel">
      {ultimo && (
        <div className={`form-aviso ${ultimo.estado === "ok" ? "exito" : "error"}`} role={ultimo.estado === "ok" ? "status" : "alert"}>
          {ultimo.estado === "ok" ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
          <span>{ultimo.mensaje}</span>
        </div>
      )}

      <form action={guardar} className="vab-estado-form">
        <input type="hidden" name="docEntry" value={docEntry} />
        <input type="hidden" name="lineNum" value={lineNum} />
        <Campo id="vab-estado" etiqueta="Estado" obligatorio ayuda={ESTADO_DESCRIPCION[estado]}>
          {(props) => (
            <select {...props} name="estado" value={estado} onChange={(e) => setEstado(e.target.value as EstadoVab)}>
              {ESTADOS.map((e) => <option key={e} value={e}>{e}{e === estadoCalculado ? " (calculado desde SAP)" : ""}</option>)}
            </select>
          )}
        </Campo>
        <Campo id="vab-motivo" etiqueta="Motivo del cambio" obligatorio ayuda={`${motivo.length} de 500 caracteres. Explica por qué no coincide con SAP.`}>
          {(props) => <textarea {...props} name="motivo" rows={3} maxLength={500} required minLength={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo: el proveedor entregó el 10/11, pero la entrada se registró tarde en SAP" />}
        </Campo>
        <div className="form-acciones">
          {manual && (
            <button type="button" className="billing-secondary-button" onClick={() => setConfirmar(true)} disabled={guardando || devolviendo}>
              <RotateCcw size={16} aria-hidden="true" /> Volver a automático
            </button>
          )}
          <button type="submit" className="billing-primary-button" disabled={guardando || motivo.trim().length < 3}>
            {guardando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            {guardando ? "Guardando…" : manual ? "Guardar cambio" : "Fijar estado"}
          </button>
        </div>
      </form>

      <Dialogo
        abierto={confirmar}
        onCerrar={() => { if (!devolviendo) setConfirmar(false); }}
        titulo="¿Volver al estado automático?"
        descripcion={<p>La línea dejará de estar fijada en <strong>{manual?.estado}</strong> y mostrará el estado calculado desde SAP (<strong>{estadoCalculado}</strong>). El cambio queda en el historial.</p>}
      >
        <form action={devolver} className="dialogo-formulario">
          <input type="hidden" name="docEntry" value={docEntry} />
          <input type="hidden" name="lineNum" value={lineNum} />
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setConfirmar(false)} disabled={devolviendo} autoFocus>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={devolviendo}>
              {devolviendo ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
              {devolviendo ? "Volviendo…" : "Sí, volver a automático"}
            </button>
          </div>
        </form>
      </Dialogo>
    </div>
  );
}
