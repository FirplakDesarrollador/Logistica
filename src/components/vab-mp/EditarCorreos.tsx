"use client";

import { useActionState, useState } from "react";
import { CircleAlert, LoaderCircle, Mail, Save } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { guardarCorreoContacto, guardarCorreosProveedor, type EstadoAccion } from "@/app/vab-mp/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

type Props =
  | { tipo: "proveedor"; codigo: string; nombre: string; correoPrincipal: string | null; correosContactos: string | null; sapPrincipal: string | null; sapContactos: string | null }
  | { tipo: "contacto"; codigo: number; nombre: string; correo: string | null; sapCorreo: string | null };

// Botón + diálogo para editar correos. Proveedor: correo principal y correos de contactos (aplican a todas
// sus OC). Contacto de OC: su correo (aplica a todas las OC de ese contacto). Dejar vacío = usar el de SAP.
export default function EditarCorreos(props: Props) {
  const [abierto, setAbierto] = useState(false);
  const accionBase = props.tipo === "proveedor" ? guardarCorreosProveedor : guardarCorreoContacto;
  const [resultado, accion, guardando] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    const r = await accionBase(previo, datos);
    if (r.estado === "ok") setAbierto(false);
    return r;
  }, INICIAL);
  const sapTexto = (valor: string | null) => (valor ? `En SAP: ${valor}` : "En SAP no tiene correo.");

  return (
    <>
      <button type="button" className="billing-secondary-button small" onClick={() => setAbierto(true)} aria-label={`Editar correos de ${props.nombre}`}>
        <Mail size={15} aria-hidden="true" /> Editar
      </button>
      {resultado.estado === "ok" && <span className="vab-guardado" role="status">{resultado.mensaje}</span>}

      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!guardando) setAbierto(false); }}
        titulo={props.tipo === "proveedor" ? `Correos de ${props.nombre}` : `Correo del contacto ${props.nombre}`}
        descripcion={<p>{props.tipo === "proveedor" ? "Aplican a todas las órdenes de compra de este proveedor." : "Aplica a todas las órdenes de compra asignadas a este contacto."} Deja un campo vacío para usar el correo de SAP. El cambio queda en el historial.</p>}
      >
        <form action={accion} className="dialogo-formulario">
          <input type="hidden" name="codigo" value={props.codigo} />
          {props.tipo === "proveedor" ? (
            <>
              <Campo id={`principal-${props.codigo}`} etiqueta="Correo principal" ayuda={sapTexto(props.sapPrincipal)}>
                {(p) => <input {...p} type="email" name="correoPrincipal" defaultValue={props.correoPrincipal ?? ""} autoComplete="off" />}
              </Campo>
              <Campo id={`contactos-${props.codigo}`} etiqueta="Correos de contactos" ayuda={`Separados por punto y coma. ${sapTexto(props.sapContactos)}`}>
                {(p) => <textarea {...p} name="correosContactos" rows={3} defaultValue={props.correosContactos ?? ""} />}
              </Campo>
            </>
          ) : (
            <Campo id={`contacto-${props.codigo}`} etiqueta="Correo" ayuda={sapTexto(props.sapCorreo)}>
              {(p) => <input {...p} type="email" name="correo" defaultValue={props.correo ?? ""} autoComplete="off" />}
            </Campo>
          )}
          {resultado.estado === "error" && <p className="form-error" role="alert"><CircleAlert size={15} aria-hidden="true" /> {resultado.mensaje}</p>}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={guardando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={guardando}>
              {guardando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
