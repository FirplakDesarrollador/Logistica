"use client";

import { useActionState, useState } from "react";
import { CircleAlert, ClipboardCheck, LoaderCircle } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import { generarPicking, type EstadoAccion } from "@/app/picking-traslados/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

// Genera el picking: crea la lista de picking en SAP con las líneas abiertas de las solicitudes elegidas.
// La clave única viaja con el formulario: un doble clic o un reintento no crea un segundo picking.
export default function GenerarPicking({ solicitudes, articulos, alertas, compania }: {
  solicitudes: { entry: number; num: number }[];
  articulos: number;
  alertas: number;
  compania: string;
}) {
  const [clave] = useState(() => crypto.randomUUID());
  const [abierto, setAbierto] = useState(false);
  const [resultado, enviar, enviando] = useActionState(generarPicking, INICIAL);

  return (
    <>
      {resultado.estado === "error" && (
        <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>
      )}
      <button type="button" className="billing-primary-button" onClick={() => setAbierto(true)} disabled={enviando}>
        <ClipboardCheck size={16} aria-hidden="true" /> Generar picking
      </button>
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo="¿Generar el picking?"
        descripcion={
          <>
            <p>Se crea la <strong>lista de picking en SAP ({compania})</strong> con {articulos} {articulos === 1 ? "artículo" : "artículos"} de las solicitudes {solicitudes.map((s) => s.num).join(", ")}. Es lo mismo que «Liberar para lista de picking» en SAP.</p>
            {alertas > 0 && <p><strong>{alertas} {alertas === 1 ? "artículo no tiene" : "artículos no tienen"} ubicación.</strong> Se incluyen igual; revísalos al separar.</p>}
          </>
        }
      >
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="clave" value={clave} />
          {solicitudes.map((s) => <input key={s.entry} type="hidden" name="sol" value={s.entry} />)}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando} autoFocus>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <ClipboardCheck size={16} aria-hidden="true" />}
              {enviando ? "Creando en SAP…" : "Sí, generar en SAP"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
