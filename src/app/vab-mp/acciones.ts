"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/session";
import { SIN_PERMISO_MENSAJE, tienePermiso } from "@/lib/auth/acceso";
import { createClient } from "@/lib/supabase/server";
import { cargarVisor } from "@/lib/vab-mp/datos";
import { claveLinea, TABLAS } from "@/lib/vab-mp/ediciones";
import { ESTADOS, RUTA, type EstadoVab } from "@/lib/vab-mp/types";

// Ediciones del VAB MP. La base vuelve a validar (checks y RLS @firplak.com) y pone usuario y fecha;
// el historial lo escribe un trigger (supabase/migrations/20261202_logistica_vab_mp_ediciones.sql).

export type EstadoAccion = { estado: "inicial" | "error" | "ok"; mensaje: string };

const SESION_VENCIDA: EstadoAccion = { estado: "error", mensaje: "Tu sesión expiró. Vuelve a ingresar para guardar el cambio." };
const ERROR_GUARDAR = "No pudimos guardar el cambio. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.";
const MOTIVO_MIN = 3;
const MOTIVO_MAX = 500;
const CORREO = /^[^@\s;]+@[^@\s;]+\.[^@\s;]+$/;

function entero(valor: FormDataEntryValue | null) {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

async function lineaExistente(docEntry: number, lineNum: number) {
  const { porLinea } = await cargarVisor();
  return porLinea.get(claveLinea(docEntry, lineNum)) ?? null;
}

/** Fija el estado de una línea a mano (queda fijo hasta volverlo a automático). Motivo obligatorio. */
export async function fijarEstado(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso("vab-mp.editar"))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  const docEntry = entero(formData.get("docEntry"));
  const lineNum = entero(formData.get("lineNum"));
  const estado = String(formData.get("estado") ?? "") as EstadoVab;
  const motivo = String(formData.get("motivo") ?? "").replace(/\s+/g, " ").trim();
  if (docEntry === null || lineNum === null) return { estado: "error", mensaje: "No se identificó la línea." };
  if (!ESTADOS.includes(estado)) return { estado: "error", mensaje: "Elige un estado de la lista." };
  if (motivo.length < MOTIVO_MIN) return { estado: "error", mensaje: "Escribe el motivo del cambio (mínimo 3 caracteres)." };
  if (motivo.length > MOTIVO_MAX) return { estado: "error", mensaje: `El motivo admite máximo ${MOTIVO_MAX} caracteres.` };

  const linea = await lineaExistente(docEntry, lineNum);
  if (!linea) return { estado: "error", mensaje: "La línea ya no está en la información de SAP. Recarga la página." };
  if (linea.manual?.estado === estado && linea.manual.motivo === motivo) return { estado: "ok", mensaje: "No había cambios para guardar." };

  const supabase = await createClient();
  const { error } = await supabase.from(TABLAS.estadoManual).upsert(
    { doc_entry: docEntry, line_num: lineNum, numero_oc: linea.orderNumber, numero_linea: linea.lineNumber, estado, motivo },
    { onConflict: "doc_entry,line_num" },
  );
  if (error) {
    console.error("No se pudo fijar el estado", docEntry, lineNum, error.code, error.message);
    return { estado: "error", mensaje: ERROR_GUARDAR };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `Estado de la OC ${linea.orderNumber}, línea ${linea.lineNumber}, fijado en ${estado}.` };
}

/** Quita el estado manual: la línea vuelve al estado calculado desde SAP. */
export async function volverAutomatico(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso("vab-mp.editar"))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  const docEntry = entero(formData.get("docEntry"));
  const lineNum = entero(formData.get("lineNum"));
  if (docEntry === null || lineNum === null) return { estado: "error", mensaje: "No se identificó la línea." };
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLAS.estadoManual).delete().eq("doc_entry", docEntry).eq("line_num", lineNum).select("doc_entry");
  if (error) {
    console.error("No se pudo volver a automático", docEntry, lineNum, error.code, error.message);
    return { estado: "error", mensaje: ERROR_GUARDAR };
  }
  revalidatePath(RUTA, "layout");
  return data?.length ? { estado: "ok", mensaje: "La línea volvió al estado calculado desde SAP." } : { estado: "ok", mensaje: "La línea ya estaba en automático." };
}

function limpiarCorreos(texto: string): { valor: string | null; error?: string } {
  const correos = texto.split(/[;,\s]+/).map((c) => c.trim().toLowerCase()).filter(Boolean);
  const invalido = correos.find((c) => !CORREO.test(c));
  if (invalido) return { valor: null, error: `«${invalido}» no es un correo válido.` };
  const unicos = [...new Set(correos)];
  return { valor: unicos.length ? unicos.join("; ") : null };
}

/** Edita los correos del proveedor (aplican a todas sus OC). Vacío = se usa el de SAP. */
export async function guardarCorreosProveedor(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso("vab-mp.editar"))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  const codigo = String(formData.get("codigo") ?? "").trim();
  const principal = limpiarCorreos(String(formData.get("correoPrincipal") ?? ""));
  const contactos = limpiarCorreos(String(formData.get("correosContactos") ?? ""));
  if (principal.error) return { estado: "error", mensaje: `Correo principal: ${principal.error}` };
  if (principal.valor?.includes(";")) return { estado: "error", mensaje: "El correo principal debe ser uno solo." };
  if (contactos.error) return { estado: "error", mensaje: `Correos de contactos: ${contactos.error}` };
  if ((contactos.valor?.length ?? 0) > 2000) return { estado: "error", mensaje: "Los correos de contactos superan el máximo de 2.000 caracteres." };

  const { proveedores } = await cargarVisor();
  const proveedor = proveedores.get(codigo);
  if (!proveedor) return { estado: "error", mensaje: "El proveedor no está en la información de SAP. Recarga la página." };

  // Igual a SAP = no hay edición: se guarda nulo (y si todo queda nulo, se borra la fila).
  const correoPrincipal = principal.valor === proveedor.correoPrincipal.sap ? null : principal.valor;
  const correosContactos = contactos.valor === proveedor.correosContactos.sap ? null : contactos.valor;
  const supabase = await createClient();
  const { error } = correoPrincipal === null && correosContactos === null
    ? await supabase.from(TABLAS.correoProveedor).delete().eq("codigo_proveedor", codigo)
    : await supabase.from(TABLAS.correoProveedor).upsert({ codigo_proveedor: codigo, correo_principal: correoPrincipal, correos_contactos: correosContactos }, { onConflict: "codigo_proveedor" });
  if (error) {
    console.error("No se pudieron guardar los correos del proveedor", codigo, error.code, error.message);
    return { estado: "error", mensaje: ERROR_GUARDAR };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `Correos de ${proveedor.nombre} guardados.` };
}

/** Edita el correo de un contacto de OC (aplica a todas las OC de ese contacto). Vacío = se usa el de SAP. */
export async function guardarCorreoContacto(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso("vab-mp.editar"))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  const codigo = entero(formData.get("codigo"));
  const correo = limpiarCorreos(String(formData.get("correo") ?? ""));
  if (codigo === null) return { estado: "error", mensaje: "No se identificó el contacto." };
  if (correo.error) return { estado: "error", mensaje: correo.error };
  if (correo.valor?.includes(";")) return { estado: "error", mensaje: "El correo del contacto debe ser uno solo." };

  const { contactos } = await cargarVisor();
  const contacto = contactos.get(codigo);
  if (!contacto) return { estado: "error", mensaje: "El contacto no está en la información de SAP. Recarga la página." };

  const valor = correo.valor === contacto.correo.sap ? null : correo.valor;
  const supabase = await createClient();
  const { error } = valor === null
    ? await supabase.from(TABLAS.correoContacto).delete().eq("codigo_contacto", codigo)
    : await supabase.from(TABLAS.correoContacto).upsert({ codigo_contacto: codigo, codigo_proveedor: contacto.codigoProveedor, correo: valor }, { onConflict: "codigo_contacto" });
  if (error) {
    console.error("No se pudo guardar el correo del contacto", codigo, error.code, error.message);
    return { estado: "error", mensaje: ERROR_GUARDAR };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `Correo de ${contacto.nombre ?? "el contacto"} guardado.` };
}
