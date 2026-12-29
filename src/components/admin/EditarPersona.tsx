"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, Save, UserCog, UserPlus } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { guardarPersona, type EstadoPermisos } from "@/app/admin/permisos/acciones";
import { PERMISOS_POR_MODULO, permisoConsultar } from "@/lib/auth/permisos";

const INICIAL: EstadoPermisos = { estado: "inicial", mensaje: "" };

// Permisos de una persona por módulo y acción, y el rol de administrador. Sin `email` agrega a alguien que
// aún no ha ingresado. Marcar una acción marca también «Consultar» del módulo (sin él no se entra);
// quitar «Consultar» quita las demás acciones del módulo.
export default function EditarPersona({ email, nombre, permisos = [], esAdmin = false, esUnoMismo = false }: {
  email?: string;
  nombre?: string | null;
  permisos?: string[];
  esAdmin?: boolean;
  esUnoMismo?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [marcados, setMarcados] = useState(() => new Set(permisos));
  const [resultado, guardar, guardando] = useActionState(async (previo: EstadoPermisos, datos: FormData) => {
    const r = await guardarPersona(previo, datos);
    if (r.estado === "ok") { setAbierto(false); setMotivo(""); }
    return r;
  }, INICIAL);
  const nueva = !email;

  const abrir = () => { setMarcados(new Set(permisos)); setAbierto(true); };
  const cambiar = (permiso: string, activo: boolean) => {
    const s = new Set(marcados);
    const consultar = permisoConsultar(permiso);
    if (activo) {
      s.add(permiso);
      s.add(consultar);
    } else if (permiso === consultar) {
      for (const p of [...s]) if (permisoConsultar(p) === consultar) s.delete(p);
    } else {
      s.delete(permiso);
    }
    setMarcados(s);
  };

  return (
    <>
      <button type="button" className={nueva ? "billing-primary-button" : "billing-secondary-button"} onClick={abrir}>
        {nueva ? <UserPlus size={16} aria-hidden="true" /> : <UserCog size={16} aria-hidden="true" />}
        {nueva ? "Agregar persona" : "Editar"}
        {!nueva && <span className="sr-only"> permisos de {nombre ?? email}</span>}
      </button>
      {resultado.estado !== "inicial" && !abierto && (
        <span className={`admin-resultado ${resultado.estado}`} role="status">
          {resultado.estado === "ok" ? <CheckCircle2 size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />} {resultado.mensaje}
        </span>
      )}
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!guardando) setAbierto(false); }}
        titulo={nueva ? "Agregar persona" : `Permisos de ${nombre ?? email}`}
        descripcion={<p>{nueva ? "Dale permisos antes de su primer ingreso. Solo correos @firplak.com." : email} Marca, en cada módulo, lo que puede hacer.</p>}
        ancho="amplio"
      >
        <form action={guardar} className="dialogo-formulario admin-permisos">
          {nueva ? (
            <Campo id="admin-email" etiqueta="Correo" obligatorio>
              {(props) => <input {...props} name="email" type="email" required placeholder="nombre.apellido@firplak.com" autoComplete="off" />}
            </Campo>
          ) : <input type="hidden" name="email" value={email} />}

          <div className="admin-modulos" role="group" aria-label="Permisos por módulo">
            {PERMISOS_POR_MODULO.map(({ modulo, permisos: acciones }) => {
              const dados = acciones.filter((p) => marcados.has(p.permiso)).length;
              const todos = dados === acciones.length;
              return (
                <fieldset key={modulo} className={`admin-modulo${dados ? " activo" : ""}`}>
                  <legend className="sr-only">{modulo}</legend>
                  <div className="admin-modulo-lado">
                    <strong aria-hidden="true">{modulo}</strong>
                    <span className={`admin-modulo-estado${dados ? " activo" : ""}`}>{dados ? `${dados} de ${acciones.length} acciones` : "Sin acceso"}</span>
                    <button type="button" className="admin-modulo-todo" onClick={() => {
                      const s2 = new Set(marcados);
                      for (const p of acciones) { if (todos) s2.delete(p.permiso); else s2.add(p.permiso); }
                      setMarcados(s2);
                    }}>
                      {todos ? "Quitar todo" : "Dar todo"}<span className="sr-only"> en {modulo}</span>
                    </button>
                  </div>
                  <div className="admin-modulo-acciones">
                    {acciones.map((p) => (
                      <label key={p.permiso} className={`admin-accion${marcados.has(p.permiso) ? " marcada" : ""}`}>
                        <input type="checkbox" name="permisos" value={p.permiso} checked={marcados.has(p.permiso)} onChange={(e) => cambiar(p.permiso, e.target.checked)} />
                        <span><strong>{p.accion}</strong><small>{p.descripcion}</small></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>

          <label className="form-casilla admin-casilla-admin">
            <input type="checkbox" name="admin" defaultChecked={esAdmin} disabled={esUnoMismo} />
            <span><strong>Administrador</strong><small>{esUnoMismo ? "No puedes quitarte a ti mismo este rol." : "Ve todos los módulos, puede hacer todo y administra los permisos."}</small></span>
          </label>
          {esUnoMismo && esAdmin && <input type="hidden" name="admin" value="on" />}

          <Campo id="admin-motivo-persona" etiqueta="Motivo del cambio" obligatorio ayuda="Queda en el historial. Por ejemplo: «Ingresa como auxiliar de Logística, solicitado por el jefe del área»." >
            {(props) => <textarea {...props} name="motivo" rows={2} required minLength={5} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
          </Campo>

          {resultado.estado === "error" && <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>}

          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={guardando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={guardando || motivo.trim().length < 5}>
              {guardando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
