"use client";

import { useActionState, useState } from "react";
import { CalendarCheck2, CalendarClock, CheckCircle2, CircleAlert, LoaderCircle } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import { responder, type EstadoRespuesta } from "@/app/confirmar-entrega/acciones";

const INICIAL: EstadoRespuesta = { estado: "inicial", mensaje: "" };

// Formulario del proveedor: elegir y CONFIRMAR explícitamente (POST). Abrir el enlace no registra nada.
export default function RespuestaProveedor({ token, inicial, hoy }: { token: string; inicial: "confirma" | "reprograma" | null; hoy: string }) {
  const [opcion, setOpcion] = useState<"confirma" | "reprograma" | null>(inicial);
  const [resultado, enviar, enviando] = useActionState(responder, INICIAL);

  if (resultado.estado === "ok") {
    return (
      <div className="form-aviso exito entregas-resultado" role="status">
        <CheckCircle2 size={22} aria-hidden="true" />
        <span>{resultado.mensaje}</span>
      </div>
    );
  }

  return (
    <form action={enviar} className="entregas-formulario">
      <input type="hidden" name="token" value={token} />
      <fieldset className="entregas-opciones">
        <legend>¿Puede realizar la entrega de la mercancía en la fecha programada?</legend>
        <label className={`entregas-opcion si ${opcion === "confirma" ? "activa" : ""}`}>
          <input type="radio" name="respuesta" value="confirma" checked={opcion === "confirma"} onChange={() => setOpcion("confirma")} />
          <CalendarCheck2 size={20} aria-hidden="true" /> SÍ, CONFIRMO LA ENTREGA
        </label>
        <label className={`entregas-opcion no ${opcion === "reprograma" ? "activa" : ""}`}>
          <input type="radio" name="respuesta" value="reprograma" checked={opcion === "reprograma"} onChange={() => setOpcion("reprograma")} />
          <CalendarClock size={20} aria-hidden="true" /> NO, NECESITO REPROGRAMAR LA ENTREGA
        </label>
      </fieldset>

      {opcion === "confirma" && (
        <>
          <Campo id="hora" etiqueta="Hora estimada de llegada" ayuda="Opcional. Formato de 24 horas.">
            {(props) => <input {...props} name="hora" type="time" />}
          </Campo>
          <Campo id="observaciones" etiqueta="Observaciones" ayuda="Opcional.">
            {(props) => <textarea {...props} name="observaciones" rows={2} maxLength={1000} />}
          </Campo>
        </>
      )}

      {opcion === "reprograma" && (
        <>
          <Campo id="nuevaFecha" etiqueta="Nueva fecha propuesta de entrega" obligatorio ayuda="No puede ser una fecha pasada.">
            {(props) => <input {...props} name="nuevaFecha" type="date" min={hoy} required />}
          </Campo>
          <Campo id="hora" etiqueta="Hora estimada" ayuda="Opcional. Formato de 24 horas.">
            {(props) => <input {...props} name="hora" type="time" />}
          </Campo>
          <Campo id="motivo" etiqueta="Motivo de la reprogramación" obligatorio>
            {(props) => <textarea {...props} name="motivo" rows={3} required minLength={3} maxLength={1000} />}
          </Campo>
          <Campo id="observaciones" etiqueta="Observaciones adicionales" ayuda="Opcional.">
            {(props) => <textarea {...props} name="observaciones" rows={2} maxLength={1000} />}
          </Campo>
        </>
      )}

      {resultado.estado === "error" && (
        <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>
      )}

      {opcion && (
        <button type="submit" className="billing-primary-button entregas-enviar" disabled={enviando}>
          {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : null}
          {enviando ? "Enviando…" : opcion === "confirma" ? "Confirmar entrega" : "Confirmar nueva fecha de entrega"}
        </button>
      )}
    </form>
  );
}
