"use client";

import { useActionState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from "lucide-react";
import { verificarListaSap, type EstadoAccion } from "@/app/picking-traslados/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

// Cuando SAP no respondió al crear la lista: busca en SAP si la lista quedó creada (por la marca del picking)
// y la enlaza; si no está, la crea. Así un reintento nunca duplica la lista.
export default function VerificarSap({ listaId }: { listaId: number }) {
  const [resultado, enviar, enviando] = useActionState(verificarListaSap, INICIAL);
  return (
    <form action={enviar} className="pk-verificar">
      <input type="hidden" name="lista" value={listaId} />
      {resultado.estado !== "inicial" && (
        <div className={`form-aviso ${resultado.estado === "ok" ? "exito" : "error"}`} role={resultado.estado === "ok" ? "status" : "alert"}>
          {resultado.estado === "ok" ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
          <span>{resultado.mensaje}</span>
        </div>
      )}
      <button type="submit" className="billing-primary-button" disabled={enviando}>
        {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
        {enviando ? "Verificando en SAP…" : "Verificar en SAP"}
      </button>
    </form>
  );
}
