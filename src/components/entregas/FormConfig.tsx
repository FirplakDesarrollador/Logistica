"use client";

import { useActionState } from "react";
import { CircleAlert, CircleCheck, LoaderCircle, Save } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import { guardarConfig, type EstadoAccion } from "@/app/vab-mp/entregas/acciones";
import type { ConfigEntregas } from "@/lib/entregas/types";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

function Casilla({ nombre, titulo, ayuda, marcado, deshabilitado }: { nombre: string; titulo: string; ayuda: string; marcado: boolean; deshabilitado?: boolean }) {
  return (
    <label className="form-casilla">
      <input type="checkbox" name={nombre} value="si" defaultChecked={marcado} disabled={deshabilitado} />
      <span><strong>{titulo}</strong><small>{ayuda}</small></span>
    </label>
  );
}

/** Formulario de configuración del seguimiento de entregas. Solo editable con entregas.configurar. */
export default function FormConfig({ config, editable }: { config: ConfigEntregas; editable: boolean }) {
  const [r, accion, guardando] = useActionState(guardarConfig, INICIAL);
  return (
    <form action={accion} className="entregas-config">
      <fieldset disabled={!editable || guardando}>
        <legend>Envío y modo de pruebas</legend>
        <Casilla nombre="correosActivos" titulo="Enviar correos" ayuda="Apagado: el motor revisa SAP pero no envía solicitudes, recordatorios ni avisos." marcado={config.correos_activos} />
        <Casilla nombre="eventosActivos" titulo="Crear eventos de calendario (Teams)" ayuda="Para Almacén MP cuando el proveedor confirma o Compras aprueba una nueva fecha." marcado={config.eventos_activos} />
        <Casilla nombre="modoPruebas" titulo="Modo de pruebas" ayuda="Todos los correos y eventos van solo a los correos de prueba, con el destinatario real indicado en el mensaje." marcado={config.modo_pruebas} />
        <Campo id="prueba" etiqueta="Correos de prueba" ayuda="Cuentas @firplak.com separadas por punto y coma.">
          {(p) => <input {...p} name="prueba" defaultValue={config.correos_prueba.join("; ")} />}
        </Campo>
      </fieldset>

      <fieldset disabled={!editable || guardando}>
        <legend>Buzones y destinatarios</legend>
        <Campo id="remitente" etiqueta="Buzón remitente" ayuda="Cuenta @firplak.com desde la que salen los correos.">
          {(p) => <input {...p} name="remitente" type="email" defaultValue={config.correo_remitente ?? ""} />}
        </Campo>
        <Campo id="organizadora" etiqueta="Cuenta organizadora de eventos" ayuda="Cuenta @firplak.com en cuyo calendario se crean los eventos.">
          {(p) => <input {...p} name="organizadora" type="email" defaultValue={config.cuenta_organizadora ?? ""} />}
        </Campo>
        <Campo id="almacen" etiqueta="Correo de Almacén MP" ayuda="Recibe los eventos y los avisos de confirmación.">
          {(p) => <input {...p} name="almacen" type="email" defaultValue={config.correo_almacen_mp ?? ""} />}
        </Campo>
        <Campo id="compras" etiqueta="Correos de Compras" ayuda="Reciben las reprogramaciones y las entregas sin confirmación. Separados por punto y coma.">
          {(p) => <textarea {...p} name="compras" rows={2} defaultValue={config.correos_compras.join("; ")} />}
        </Campo>
        <Casilla nombre="avisarCompras" titulo="Avisar a Compras si el proveedor no responde" ayuda="Cuando llega la fecha de entrega sin respuesta." marcado={config.avisar_compras_sin_respuesta} />
      </fieldset>

      <fieldset disabled={!editable || guardando}>
        <legend>Reglas</legend>
        <div className="entregas-config-fila">
          <Campo id="hora" etiqueta="Hora de envío" ayuda="Hora de Colombia desde la que salen las solicitudes del día.">
            {(p) => <input {...p} name="hora" type="time" defaultValue={config.hora_ejecucion} required />}
          </Campo>
          <Campo id="tipoDias" etiqueta="Tipo de días">
            {(p) => (
              <select {...p} name="tipoDias" defaultValue={config.tipo_dias}>
                <option value="calendario">Calendario</option>
                <option value="habiles">Hábiles (sin domingos ni festivos)</option>
              </select>
            )}
          </Campo>
          <Campo id="vigencia" etiqueta="Vigencia del enlace (días)">
            {(p) => <input {...p} name="vigencia" type="number" min={1} max={60} defaultValue={config.vigencia_enlace_dias} required />}
          </Campo>
        </div>
        <div className="entregas-config-fila">
          <Campo id="recordatorioHoras" etiqueta="Recordar cada (horas)">
            {(p) => <input {...p} name="recordatorioHoras" type="number" min={1} max={168} defaultValue={config.recordatorio_horas} required />}
          </Campo>
          <Campo id="maxRecordatorios" etiqueta="Máximo de recordatorios">
            {(p) => <input {...p} name="maxRecordatorios" type="number" min={0} max={10} defaultValue={config.max_recordatorios} required />}
          </Campo>
          <Campo id="duracion" etiqueta="Duración del evento (min)">
            {(p) => <input {...p} name="duracion" type="number" min={15} max={480} defaultValue={config.duracion_evento_min} required />}
          </Campo>
          <Campo id="horaEvento" etiqueta="Hora del evento si no la indican" ayuda="Vacío: evento de todo el día.">
            {(p) => <input {...p} name="horaEvento" type="time" defaultValue={config.hora_evento_defecto ?? ""} />}
          </Campo>
        </div>
        <Casilla nombre="fechaEstimada" titulo="Estimar la fecha si la OC no la tiene" ayuda="Fecha de la OC + lead time del proveedor. La solicitud indica que es estimada." marcado={config.usar_fecha_estimada} />
        <Campo id="asunto" etiqueta="Asunto del correo al proveedor" ayuda="{oc} se reemplaza por los números de orden de compra.">
          {(p) => <input {...p} name="asunto" defaultValue={config.asunto_plantilla} required maxLength={200} />}
        </Campo>
      </fieldset>

      {r.estado === "ok" && <p className="form-aviso exito" role="status"><CircleCheck size={16} aria-hidden="true" /><span>{r.mensaje}</span></p>}
      {r.estado === "error" && <p className="form-aviso error" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{r.mensaje}</span></p>}
      {editable && (
        <button type="submit" className="billing-primary-button entregas-guardar" disabled={guardando}>
          {guardando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          {guardando ? "Guardando…" : "Guardar configuración"}
        </button>
      )}
    </form>
  );
}
