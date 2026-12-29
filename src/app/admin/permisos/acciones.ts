"use server";

import { revalidatePath } from "next/cache";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { esCorreoPermitido } from "@/lib/auth/dominio";
import { PERMISOS_VALIDOS, permisoConsultar } from "@/lib/auth/permisos";
import { createClient } from "@/lib/supabase/server";

// Cambios de permisos. Todo pasa por logistica.cambiar_permisos() en una transacción: valida que sea
// administrador, exige el motivo y los triggers escriben el historial.

export type EstadoPermisos = { estado: "inicial" | "error" | "ok"; mensaje: string };

type Cambio = Record<string, string | number | string[]>;

const RUTA = "/admin/permisos";

function motivoDe(formData: FormData) {
  return String(formData.get("motivo") ?? "").replace(/\s+/g, " ").trim();
}

async function aplicar(motivo: string, cambios: Cambio[], ok: string): Promise<EstadoPermisos> {
  if (!(await obtenerAcceso()).esAdmin) return { estado: "error", mensaje: "Solo un administrador puede cambiar permisos." };
  if (motivo.length < 5) return { estado: "error", mensaje: "Escribe el motivo del cambio (mínimo 5 caracteres)." };
  if (motivo.length > 500) return { estado: "error", mensaje: "El motivo admite máximo 500 caracteres." };
  if (cambios.length === 0) return { estado: "ok", mensaje: "No había cambios para guardar." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cambiar_permisos", { p_motivo: motivo, p_cambios: cambios });
  if (error) {
    console.error("No se pudieron cambiar los permisos", error.code, error.message);
    // Los mensajes de la base están escritos para el usuario (P0001 = raise exception).
    return { estado: "error", mensaje: error.code === "P0001" || error.code === "42501" ? error.message : "No pudimos guardar el cambio. Intenta de nuevo." };
  }
  revalidatePath(RUTA);
  return { estado: "ok", mensaje: ok };
}

/**
 * Permisos por módulo y acción, y rol de administrador, de una persona (existente o nueva).
 * Dar una acción de un módulo incluye su «Consultar»: sin él no se puede entrar al módulo.
 */
export async function guardarPersona(_previo: EstadoPermisos, formData: FormData): Promise<EstadoPermisos> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!esCorreoPermitido(email) || !/^[^\s@]+@[^\s@]+$/.test(email)) return { estado: "error", mensaje: "Escribe un correo @firplak.com válido." };
  const nuevos = new Set(formData.getAll("permisos").map(String).filter((p) => PERMISOS_VALIDOS.has(p)));
  for (const p of [...nuevos]) if (PERMISOS_VALIDOS.has(permisoConsultar(p))) nuevos.add(permisoConsultar(p));
  const admin = formData.get("admin") === "on";

  const supabase = await createClient();
  const [actualesRes, esAdmin] = await Promise.all([
    supabase.from("usuario_permisos").select("permiso").eq("email", email),
    supabase.from("administradores").select("email").eq("email", email),
  ]);
  if (actualesRes.error || esAdmin.error) return { estado: "error", mensaje: "No pudimos leer los permisos actuales. Recarga la página." };
  const actuales = new Set((actualesRes.data ?? []).map((a) => a.permiso));
  const cambios: Cambio[] = [];
  for (const p of nuevos) if (!actuales.has(p)) cambios.push({ op: "dar_permiso", email, permiso: p });
  for (const p of actuales) if (!nuevos.has(p)) cambios.push({ op: "retirar_permiso", email, permiso: p });
  const eraAdmin = (esAdmin.data ?? []).length > 0;
  if (admin && !eraAdmin) cambios.push({ op: "dar_admin", email });
  if (!admin && eraAdmin) cambios.push({ op: "quitar_admin", email });
  return aplicar(motivoDe(formData), cambios, `Permisos de ${email} guardados.`);
}
