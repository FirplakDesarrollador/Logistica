import "server-only";
import { createClient } from "@/lib/supabase/server";

// Lectura de permisos para /admin/permisos. El RLS solo entrega estas tablas a administradores.
// Desde el 2026-12-29 los permisos son por persona (logistica.usuario_permisos); los perfiles ya no se usan.

export type Persona = {
  email: string;
  nombre: string | null;
  ultimoIngreso: string | null;
  esAdmin: boolean;
  /** Permisos «<módulo>.<acción>» dados a la persona (logistica.usuario_permisos). */
  permisos: string[];
};

export type EntradaHistorial = {
  id: number;
  accion: string;
  email: string | null;
  perfilNombre: string | null;
  permiso: string | null;
  detalle: string | null;
  afectados: string[] | null;
  motivo: string | null;
  actor: string;
  fecha: string;
};

export async function cargarPermisos() {
  const supabase = await createClient();
  const [usuarios, admins, permisos, historial] = await Promise.all([
    supabase.from("usuarios").select("email, nombre, ultimo_ingreso"),
    supabase.from("administradores").select("email"),
    supabase.from("usuario_permisos").select("email, permiso"),
    supabase.from("permisos_historial").select("id, accion, email, perfil_nombre, permiso, detalle, afectados, motivo, actor, fecha").order("fecha", { ascending: false }).limit(300),
  ]);
  for (const r of [usuarios, admins, permisos, historial]) if (r.error) throw new Error(`No se pudieron leer los permisos: ${r.error.message}`);

  const personas = new Map<string, Persona>();
  const asegurar = (email: string) => {
    let p = personas.get(email);
    if (!p) { p = { email, nombre: null, ultimoIngreso: null, esAdmin: false, permisos: [] }; personas.set(email, p); }
    return p;
  };
  for (const u of usuarios.data ?? []) Object.assign(asegurar(u.email), { nombre: u.nombre, ultimoIngreso: u.ultimo_ingreso });
  for (const a of admins.data ?? []) asegurar(a.email).esAdmin = true;
  for (const p of permisos.data ?? []) asegurar(p.email).permisos.push(p.permiso);
  for (const p of personas.values()) p.permisos.sort();

  const listaPersonas = [...personas.values()].sort((a, b) => (a.nombre ?? a.email).localeCompare(b.nombre ?? b.email, "es"));
  const historialLista: EntradaHistorial[] = (historial.data ?? []).map((h) => ({
    id: h.id, accion: h.accion, email: h.email, perfilNombre: h.perfil_nombre, permiso: h.permiso, detalle: h.detalle,
    afectados: h.afectados, motivo: h.motivo, actor: h.actor, fecha: h.fecha,
  }));
  return { personas: listaPersonas, historial: historialLista };
}

export const ACCION_TEXTO: Record<string, string> = {
  dar_admin: "Dio el rol de administrador",
  quitar_admin: "Quitó el rol de administrador",
  asignar_perfil: "Asignó el perfil",
  quitar_perfil: "Quitó el perfil",
  crear_perfil: "Creó el perfil",
  editar_perfil: "Editó el perfil",
  eliminar_perfil: "Eliminó el perfil",
  agregar_permiso: "Agregó un permiso al perfil",
  quitar_permiso: "Quitó un permiso del perfil",
  dar_permiso: "Dio un permiso",
  retirar_permiso: "Quitó un permiso",
};
