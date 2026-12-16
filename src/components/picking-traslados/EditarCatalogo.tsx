"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, PencilLine, Plus, Save, X } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import { asignarPlanta, guardarArticulo, quitarPlanta } from "@/app/picking-traslados/acciones-pasillos";
import type { EstadoAccion } from "@/lib/picking-traslados/servidor";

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

type Opcion = { codigo: string; significado: string };

/** Editar (o agregar) un artículo del catálogo: pasillo y MP pesada. */
export function EditarArticulo({ articulo, ubicaciones }: {
  articulo: { itemCode: string; descripcion: string | null; pasillo: string | null; pesado: boolean } | null; // null = nuevo
  ubicaciones: Opcion[];
}) {
  const nuevo = articulo === null;
  const [abierto, setAbierto] = useState(false);
  const [resultado, enviar, enviando] = useActionState(async (p: EstadoAccion, d: FormData) => {
    const r = await guardarArticulo(p, d);
    if (r.estado === "ok") setAbierto(false);
    return r;
  }, INICIAL);
  return (
    <>
      {resultado.estado === "ok" && !abierto ? <span className="pk-guardado" role="status">Guardado</span> : null}
      <button type="button" className={nuevo ? "billing-primary-button" : "pk-icono"} onClick={() => setAbierto(true)} aria-label={nuevo ? undefined : `Editar ${articulo.itemCode}`}>
        {nuevo ? <><Plus size={16} aria-hidden="true" /> Agregar artículo</> : <PencilLine size={16} aria-hidden="true" />}
      </button>
      <Dialogo abierto={abierto} onCerrar={() => { if (!enviando) setAbierto(false); }} titulo={nuevo ? "Agregar artículo al catálogo" : `Editar ${articulo.itemCode}`}
        descripcion={<p>{nuevo ? "Para artículos que aparecen en las solicitudes y no tienen pasillo." : articulo.descripcion ?? ""}</p>}>
        <form action={enviar} className="dialogo-formulario pk-form">
          <Aviso r={resultado.estado === "error" ? resultado : INICIAL} />
          <input type="hidden" name="nuevo" value={nuevo ? "1" : "0"} />
          {nuevo ? (
            <>
              <label className="pk-observaciones" htmlFor="art-codigo"><span>Código del artículo (como en SAP)</span>
                <input id="art-codigo" name="itemCode" required maxLength={50} placeholder="CMPD04-0040-000-0000" autoComplete="off" />
              </label>
              <label className="pk-observaciones" htmlFor="art-desc"><span>Descripción</span>
                <input id="art-desc" name="descripcion" maxLength={300} autoComplete="off" />
              </label>
            </>
          ) : <input type="hidden" name="itemCode" value={articulo.itemCode} />}
          <label className="pk-observaciones" htmlFor="art-pasillo"><span>Pasillo</span>
            <select id="art-pasillo" name="pasillo" defaultValue={articulo?.pasillo ?? ""}>
              <option value="">Sin pasillo (sale con alerta)</option>
              {ubicaciones.map((u) => <option key={u.codigo} value={u.codigo}>{u.codigo} · {u.significado}</option>)}
            </select>
          </label>
          <label className="pk-check-label" htmlFor="art-pesado">
            <input id="art-pesado" name="pesado" type="checkbox" className="pk-check" defaultChecked={articulo?.pesado ?? false} /> Es MP pesada
          </label>
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {enviando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

/** Plantas que pueden recibir en un almacén: quitar (chip) y agregar (lista de plantas de empleados). */
export function PlantasAlmacen({ almacen, asignadas, plantas, editable }: { almacen: string; asignadas: string[]; plantas: string[]; editable: boolean }) {
  const [planta, setPlanta] = useState("");
  const [resAsignar, asignar, asignando] = useActionState(async (p: EstadoAccion, d: FormData) => {
    const r = await asignarPlanta(p, d);
    if (r.estado === "ok") setPlanta("");
    return r;
  }, INICIAL);
  const [resQuitar, quitar, quitando] = useActionState(quitarPlanta, INICIAL);
  const ultimo = [resAsignar, resQuitar].find((r) => r.estado === "error");
  const libres = plantas.filter((p) => !asignadas.includes(p));
  return (
    <div className="pk-plantas">
      {ultimo && <Aviso r={ultimo} />}
      <span className="pk-chips">
        {asignadas.length === 0 && <span className="pk-alerta">Nadie puede recibir</span>}
        {asignadas.map((p) => (
          <form key={p} action={quitar} className="pk-chip">
            <input type="hidden" name="almacen" value={almacen} />
            <input type="hidden" name="planta" value={p} />
            {p}
            {editable && <button type="submit" className="pk-icono" disabled={quitando} aria-label={`Quitar ${p} de ${almacen}`}><X size={13} aria-hidden="true" /></button>}
          </form>
        ))}
      </span>
      {editable && libres.length > 0 && (
        <form action={asignar} className="pk-asignar">
          <input type="hidden" name="almacen" value={almacen} />
          <label className="sr-only" htmlFor={`planta-${almacen}`}>Agregar planta a {almacen}</label>
          <select id={`planta-${almacen}`} name="planta" value={planta} onChange={(e) => setPlanta(e.target.value)}>
            <option value="">Agregar planta…</option>
            {libres.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <button type="submit" className="pk-icono" disabled={!planta || asignando} aria-label={`Agregar planta a ${almacen}`}>
            {asignando ? <LoaderCircle size={15} className="billing-spin" aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
          </button>
        </form>
      )}
    </div>
  );
}
