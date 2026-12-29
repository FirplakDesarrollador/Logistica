"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { CircleAlert, LoaderCircle, Search, Signature, TriangleAlert, UserCheck } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import FirmaPantalla from "@/components/picking-traslados/FirmaPantalla";
import { buscarReceptores, registrarEntrega } from "@/app/picking-traslados/acciones-entrega";
import type { EstadoAccion } from "@/app/picking-traslados/acciones";
import type { Receptor } from "@/lib/picking-traslados/types";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };
const fmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });

export type ArticuloEntrega = { clave: string; itemCode: string; descripcion: string; unidad: string; separado: number; destinos: string };

// Entrega con firma: quién recibe (empleados activos de las plantas del destino), cantidades entregadas por
// artículo (por defecto, lo separado), observaciones y firma en pantalla. Al confirmar, la app guarda la firma
// cifrada y crea en SAP la transferencia de stock de cada solicitud.
export default function RegistrarEntrega({ listaId, articulos, plantas, sinPlantas, compania }: {
  listaId: number;
  articulos: ArticuloEntrega[];
  plantas: string[]; // plantas permitidas (todas las de los destinos)
  sinPlantas: string[]; // almacenes de destino sin plantas asignadas
  compania: string;
}) {
  const [clave] = useState(() => crypto.randomUUID());
  const [texto, setTexto] = useState("");
  const [opciones, setOpciones] = useState<Receptor[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [receptor, setReceptor] = useState<Receptor | null>(null);
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(articulos.map((a) => [a.clave, String(a.separado)])));
  const [observaciones, setObservaciones] = useState("");
  const [firma, setFirma] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const enviandoRef = useRef(false); // bloqueo contra doble toque
  const [resultado, enviar, enviando] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    if (enviandoRef.current) return previo;
    enviandoRef.current = true;
    try {
      const r = await registrarEntrega(previo, datos);
      setConfirmar(false);
      return r;
    } finally {
      enviandoRef.current = false;
    }
  }, INICIAL);

  // Búsqueda de personas con espera corta mientras se escribe.
  useEffect(() => {
    if (sinPlantas.length) return;
    const t = window.setTimeout(async () => {
      setBuscando(true);
      setOpciones(await buscarReceptores(texto, plantas));
      setBuscando(false);
    }, 300);
    return () => window.clearTimeout(t);
  }, [texto, plantas, sinPlantas.length]);

  const numero = (t: string) => Number(t.replace(",", "."));
  const invalidos = articulos.filter((a) => { const v = valores[a.clave] ?? ""; const q = numero(v); return v.trim() === "" || !Number.isFinite(q) || q < 0 || q > a.separado; });
  const incompletos = articulos.filter((a) => numero(valores[a.clave] ?? "") < a.separado);
  const faltan = [!receptor && "quién recibe", !firma && "la firma", invalidos.length > 0 && "cantidades válidas"].filter(Boolean) as string[];

  if (sinPlantas.length) {
    return (
      <div className="billing-alert" role="alert">
        <TriangleAlert size={18} aria-hidden="true" />
        <span>No se puede registrar la entrega: {sinPlantas.length === 1 ? "el almacén" : "los almacenes"} {sinPlantas.join(", ")} no {sinPlantas.length === 1 ? "tiene" : "tienen"} plantas asignadas. Configúralo en «Pasillos y almacenes» para saber quién puede recibir.</span>
      </div>
    );
  }

  return (
    <form ref={formRef} action={enviar} className="pk-entrega">
      <input type="hidden" name="lista" value={listaId} />
      <input type="hidden" name="clave" value={clave} />
      <input type="hidden" name="receptor" value={receptor?.id ?? ""} />
      <input type="hidden" name="firma" value={firma} />

      {resultado.estado === "error" && (
        <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>
      )}

      <section className="pk-paso" aria-labelledby="paso-receptor">
        <h3 id="paso-receptor"><span className="pk-paso-n">1</span> Quién recibe</h3>
        <p className="pk-ayuda">Solo personas activas de {plantas.length === 1 ? "la planta" : "las plantas"} {plantas.join(", ")}, que {plantas.length === 1 ? "es la" : "son las"} del almacén de destino.</p>
        {receptor ? (
          <div className="pk-receptor">
            <UserCheck size={20} aria-hidden="true" />
            <div><strong>{receptor.nombre}</strong><small>{[receptor.cargo, receptor.area, receptor.planta].filter(Boolean).join(" · ")}</small></div>
            <button type="button" className="billing-secondary-button" onClick={() => { setReceptor(null); setFirma(""); }}>Cambiar</button>
          </div>
        ) : (
          <>
            <label className="pk-buscar" htmlFor="pk-buscar-receptor">
              <Search size={16} aria-hidden="true" />
              <input id="pk-buscar-receptor" type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe el nombre de quien recibe" autoComplete="off" />
              {buscando && <LoaderCircle size={16} className="billing-spin" aria-hidden="true" />}
            </label>
            <ul className="pk-opciones" aria-label="Personas encontradas">
              {opciones.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setReceptor(p)}>
                    <strong>{p.nombre}</strong>
                    <small>{[p.cargo, p.area, p.planta].filter(Boolean).join(" · ")}</small>
                  </button>
                </li>
              ))}
              {!buscando && opciones.length === 0 && <li className="modulo-sin-marca">No hay personas activas con ese nombre en {plantas.join(", ")}.</li>}
            </ul>
          </>
        )}
      </section>

      <section className="pk-paso" aria-labelledby="paso-cantidades">
        <h3 id="paso-cantidades"><span className="pk-paso-n">2</span> Cantidades entregadas</h3>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Cantidades entregadas por artículo">
          <table className="billing-data-table modulo-tabla pk-tabla">
            <thead>
              <tr>
                <th scope="col">Artículo</th>
                <th scope="col" className="num">Separado</th>
                <th scope="col" className="num">Entregado</th>
                <th scope="col">Unidad</th>
                <th scope="col">Destino</th>
              </tr>
            </thead>
            <tbody>
              {articulos.map((a) => {
                const id = `e-${a.clave}`;
                const v = valores[a.clave] ?? "";
                const malo = invalidos.includes(a);
                return (
                  <tr key={a.clave}>
                    <td className="pk-articulo"><label htmlFor={id}>{a.descripcion || a.itemCode}</label><small>{a.itemCode}</small></td>
                    <td className="num"><strong>{fmt.format(a.separado)}</strong></td>
                    <td className="num">
                      <input id={id} name={`q:${a.clave}`} className={`pk-cantidad${malo ? " invalida" : numero(v) < a.separado ? " faltante" : ""}`} inputMode="decimal" autoComplete="off"
                        value={v} onChange={(e) => setValores({ ...valores, [a.clave]: e.target.value })} aria-invalid={malo} />
                      {malo && <small className="pk-error">Entre 0 y {fmt.format(a.separado)}</small>}
                    </td>
                    <td>{a.unidad || "—"}</td>
                    <td>{a.destinos}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <label className="pk-observaciones" htmlFor="pk-obs">
          <span>Observaciones (opcional)</span>
          <textarea id="pk-obs" name="observaciones" rows={2} maxLength={1000} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Por ejemplo: llegó una caja golpeada" />
        </label>
      </section>

      <section className="pk-paso" aria-labelledby="paso-firma">
        <h3 id="paso-firma"><span className="pk-paso-n">3</span> Firma de quien recibe</h3>
        {receptor ? <FirmaPantalla firma={firma} onCambio={setFirma} nombre={receptor.nombre} /> : <p className="modulo-sin-marca">Primero elige quién recibe.</p>}
      </section>

      <div className="form-acciones pk-acciones-pie">
        {faltan.length > 0 && <span className="pk-ayuda">Falta: {faltan.join(", ")}.</span>}
        <button type="button" className="billing-primary-button" disabled={faltan.length > 0 || enviando} onClick={() => setConfirmar(true)}>
          <Signature size={16} aria-hidden="true" /> Registrar entrega
        </button>
      </div>

      <Dialogo
        abierto={confirmar}
        onCerrar={() => { if (!enviando) setConfirmar(false); }}
        titulo="¿Registrar la entrega?"
        descripcion={
          <>
            <p>Recibe <strong>{receptor?.nombre}</strong>. Se guarda la firma cifrada y se crea en <strong>SAP ({compania})</strong> la transferencia de stock de cada solicitud con las cantidades entregadas.</p>
            {incompletos.length > 0 && <p><strong>{incompletos.length} {incompletos.length === 1 ? "artículo se entrega" : "artículos se entregan"} con menos de lo separado.</strong> Lo que falte sigue pendiente en la solicitud.</p>}
          </>
        }
      >
        <div className="dialogo-acciones">
          <button type="button" className="billing-secondary-button" onClick={() => setConfirmar(false)} disabled={enviando} autoFocus>Cancelar</button>
          <button type="button" className="billing-primary-button" disabled={enviando} onClick={() => formRef.current?.requestSubmit()}>
            {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Signature size={16} aria-hidden="true" />}
            {enviando ? "Creando transferencias en SAP…" : "Sí, registrar y transferir"}
          </button>
        </div>
      </Dialogo>
    </form>
  );
}
