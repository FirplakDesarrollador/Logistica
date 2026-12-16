"use client";

import { useActionState, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, Dumbbell, LoaderCircle, PackageCheck, TriangleAlert } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import { confirmarSeparado, type EstadoAccion } from "@/app/picking-traslados/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

export type ArticuloSeparar = {
  clave: string; // itemCode|unidad
  itemCode: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  pesado: boolean;
  alerta: string | null;
  solicitudes: string;
};
export type GrupoSeparar = { titulo: string; detalle: string | null; alerta: boolean; articulos: ArticuloSeparar[] };

const fmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });

// Confirmar lo separado por artículo (por defecto, lo solicitado). Al confirmar, la app efectúa el picking en SAP
// con esas cantidades (equivale a «Efectuar picking» en SAP).
export default function ConfirmarSeparado({ listaId, sapLista, grupos }: { listaId: number; sapLista: number; grupos: GrupoSeparar[] }) {
  const inicial = Object.fromEntries(grupos.flatMap((g) => g.articulos.map((a) => [a.clave, String(a.cantidad)])));
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [abierto, setAbierto] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [resultado, enviar, enviando] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    const r = await confirmarSeparado(previo, datos);
    setAbierto(false);
    return r;
  }, INICIAL);

  const articulos = grupos.flatMap((g) => g.articulos);
  const numero = (t: string) => Number(t.replace(",", "."));
  const invalidos = articulos.filter((a) => { const q = numero(valores[a.clave] ?? ""); return (valores[a.clave] ?? "").trim() === "" || !Number.isFinite(q) || q < 0 || q > a.cantidad; });
  const incompletos = articulos.filter((a) => numero(valores[a.clave] ?? "") < a.cantidad);

  return (
    <form ref={formRef} action={enviar} className="pk-separar">
      <input type="hidden" name="lista" value={listaId} />
      {resultado.estado !== "inicial" && (
        <div className={`form-aviso ${resultado.estado === "ok" ? "exito" : "error"}`} role={resultado.estado === "ok" ? "status" : "alert"}>
          {resultado.estado === "ok" ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
          <span>{resultado.mensaje}</span>
        </div>
      )}

      {grupos.map((g) => (
        <section key={g.titulo} className={`pk-grupo${g.alerta ? " alerta" : ""}`}>
          <h3>{g.alerta && <TriangleAlert size={16} aria-hidden="true" />}{g.titulo}{g.detalle ? <small>{g.detalle}</small> : null}</h3>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label={`Artículos de ${g.titulo}`}>
            <table className="billing-data-table modulo-tabla pk-tabla">
              <thead>
                <tr>
                  <th scope="col">Artículo</th>
                  <th scope="col" className="num">Solicitado</th>
                  <th scope="col" className="num">Separado</th>
                  <th scope="col">Unidad</th>
                  <th scope="col">Solicitudes</th>
                  <th scope="col">Marcas</th>
                </tr>
              </thead>
              <tbody>
                {g.articulos.map((a) => {
                  const id = `q-${a.clave}`;
                  const v = valores[a.clave] ?? "";
                  const malo = invalidos.includes(a);
                  return (
                    <tr key={a.clave}>
                      <td className="pk-articulo"><label htmlFor={id}>{a.descripcion || a.itemCode}</label><small>{a.itemCode}</small></td>
                      <td className="num"><strong>{fmt.format(a.cantidad)}</strong></td>
                      <td className="num">
                        <input id={id} name={`q:${a.clave}`} className={`pk-cantidad${malo ? " invalida" : numero(v) < a.cantidad ? " faltante" : ""}`} inputMode="decimal" autoComplete="off"
                          value={v} onChange={(e) => setValores({ ...valores, [a.clave]: e.target.value })} aria-invalid={malo} aria-describedby={malo ? `${id}-error` : undefined} />
                        {malo && <small id={`${id}-error`} className="pk-error">Entre 0 y {fmt.format(a.cantidad)}</small>}
                      </td>
                      <td>{a.unidad || "—"}</td>
                      <td className="pk-solicitudes">{a.solicitudes}</td>
                      <td>
                        <span className="pk-marcas">
                          {a.pesado && <span className="pk-marca pesado"><Dumbbell size={12} aria-hidden="true" /> Pesado</span>}
                          {a.alerta && <span className="pk-marca alerta"><TriangleAlert size={12} aria-hidden="true" /> {a.alerta}</span>}
                          {!a.pesado && !a.alerta && <span className="modulo-sin-marca">—</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <div className="form-acciones pk-acciones-pie">
        <button type="button" className="billing-primary-button" disabled={enviando || invalidos.length > 0} onClick={() => setAbierto(true)}>
          <PackageCheck size={16} aria-hidden="true" /> Confirmar lo separado
        </button>
      </div>

      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo="¿Confirmar lo separado?"
        descripcion={
          <>
            <p>Se registra el picking en la <strong>lista {sapLista} de SAP</strong> con las cantidades separadas (es «Efectuar picking» en SAP).</p>
            {incompletos.length > 0 && <p><strong>{incompletos.length} {incompletos.length === 1 ? "artículo queda" : "artículos quedan"} con menos de lo solicitado.</strong> Lo que falte sigue pendiente en la solicitud.</p>}
          </>
        }
      >
        <div className="dialogo-acciones">
          <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando} autoFocus>Cancelar</button>
          <button type="button" className="billing-primary-button" disabled={enviando} onClick={() => formRef.current?.requestSubmit()}>
            {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <PackageCheck size={16} aria-hidden="true" />}
            {enviando ? "Registrando en SAP…" : "Sí, registrar en SAP"}
          </button>
        </div>
      </Dialogo>
    </form>
  );
}
