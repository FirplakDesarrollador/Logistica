"use client";

import { useActionState, useState } from "react";
import { Ban, CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import { anularPicking, type EstadoAccion } from "@/app/picking-traslados/acciones";
import { reintentarTransferencias } from "@/app/picking-traslados/acciones-entrega";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

function Aviso({ r }: { r: EstadoAccion }) {
  if (r.estado === "inicial") return null;
  return (
    <div className={`form-aviso ${r.estado === "ok" ? "exito" : "error"}`} role={r.estado === "ok" ? "status" : "alert"}>
      {r.estado === "ok" ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
      <span>{r.mensaje}</span>
    </div>
  );
}

/** Anular un picking en la app (con motivo). No toca SAP. */
export function AnularPicking({ listaId, sapLista }: { listaId: number; sapLista: number | null }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [resultado, enviar, enviando] = useActionState(async (p: EstadoAccion, d: FormData) => {
    const r = await anularPicking(p, d);
    if (r.estado === "ok") setAbierto(false);
    return r;
  }, INICIAL);
  return (
    <>
      <Aviso r={resultado} />
      <button type="button" className="billing-secondary-button" onClick={() => setAbierto(true)}><Ban size={16} aria-hidden="true" /> Anular picking</button>
      <Dialogo abierto={abierto} onCerrar={() => { if (!enviando) setAbierto(false); }} titulo="¿Anular el picking?" tono="peligro"
        descripcion={<p>Las líneas de las solicitudes quedan libres para otro picking. {sapLista ? <>La app <strong>no cierra la lista {sapLista} en SAP</strong>: ciérrala allá para liberar lo reservado.</> : null}</p>}>
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="lista" value={listaId} />
          <label className="pk-observaciones" htmlFor="pk-motivo">
            <span>Motivo (obligatorio)</span>
            <textarea id="pk-motivo" name="motivo" rows={3} maxLength={500} required minLength={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo: la solicitud se canceló" />
          </label>
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando} autoFocus>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando || motivo.trim().length < 3}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Ban size={16} aria-hidden="true" />}
              {enviando ? "Anulando…" : "Sí, anular"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

/** Reintenta las transferencias que SAP no creó (verifica antes en SAP para no duplicar). */
export function ReintentarTransferencias({ entregaId }: { entregaId: number }) {
  const [resultado, enviar, enviando] = useActionState(reintentarTransferencias, INICIAL);
  return (
    <form action={enviar} className="pk-verificar">
      <input type="hidden" name="entrega" value={entregaId} />
      <Aviso r={resultado} />
      <button type="submit" className="billing-primary-button" disabled={enviando}>
        {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
        {enviando ? "Creando en SAP…" : "Reintentar transferencias"}
      </button>
    </form>
  );
}
