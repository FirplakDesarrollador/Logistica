"use server";

import { revalidatePath } from "next/cache";
import { SIN_PERMISO_MENSAJE, tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { RUTA_PICKING } from "@/lib/picking-traslados/types";
import type { EstadoAccion } from "@/lib/picking-traslados/servidor";

// Catálogo de pasillos y relación almacén → plantas. Se guarda con la sesión del usuario: el RLS exige
// «picking-traslados.pasillos» y el historial lo escribe un trigger. No toca SAP.

const SESION_VENCIDA: EstadoAccion = { estado: "error", mensaje: "Tu sesión expiró. Vuelve a ingresar e intenta de nuevo." };
const ERROR_GUARDAR = "No pudimos guardar el cambio. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.";
const RUTA = `${RUTA_PICKING}/pasillos`;

async function validar(): Promise<EstadoAccion | null> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso("picking-traslados.pasillos"))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  return null;
}

export async function guardarArticulo(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const invalido = await validar();
  if (invalido) return invalido;
  const nuevo = formData.get("nuevo") === "1";
  const itemCode = String(formData.get("itemCode") ?? "").trim().toUpperCase();
  const descripcion = String(formData.get("descripcion") ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const pasillo = String(formData.get("pasillo") ?? "").trim().toUpperCase() || null;
  const pesado = formData.get("pesado") === "on";
  if (!/^[A-Z0-9][A-Z0-9-]{2,49}$/.test(itemCode)) return { estado: "error", mensaje: "Escribe un código de artículo válido (como en SAP, p. ej. CMPD04-0040-000-0000)." };

  const supabase = await createClient();
  if (pasillo) {
    const { data: u } = await supabase.from("picking_ubicaciones").select("codigo").eq("codigo", pasillo).maybeSingle();
    if (!u) return { estado: "error", mensaje: `El pasillo ${pasillo} no existe en la lista de códigos.` };
  }
  if (nuevo) {
    const { data: existe } = await supabase.from("picking_articulos").select("item_code").eq("item_code", itemCode).maybeSingle();
    if (existe) return { estado: "error", mensaje: `El artículo ${itemCode} ya está en el catálogo; búscalo y edítalo.` };
    const { error } = await supabase.from("picking_articulos").insert({ item_code: itemCode, descripcion, pasillo, pesado });
    if (error) { console.error("No se pudo crear el artículo", error.code, error.message); return { estado: "error", mensaje: ERROR_GUARDAR }; }
  } else {
    const { data, error } = await supabase.from("picking_articulos").update({ pasillo, pesado, ...(descripcion ? { descripcion } : {}) }).eq("item_code", itemCode).select("item_code");
    if (error) { console.error("No se pudo editar el artículo", error.code, error.message); return { estado: "error", mensaje: ERROR_GUARDAR }; }
    if (!data?.length) return { estado: "error", mensaje: "El artículo ya no está en el catálogo. Recarga la página." };
  }
  revalidatePath(RUTA);
  return { estado: "ok", mensaje: `${itemCode}: ${pasillo ? `pasillo ${pasillo}` : "sin pasillo"}${pesado ? ", MP pesada" : ""}.` };
}

export async function asignarPlanta(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const invalido = await validar();
  if (invalido) return invalido;
  const almacen = String(formData.get("almacen") ?? "").trim().toUpperCase();
  const planta = String(formData.get("planta") ?? "").trim();
  if (!/^[A-Z0-9-]{2,20}$/.test(almacen) || !planta) return { estado: "error", mensaje: "Elige el almacén y la planta." };
  const supabase = await createClient();
  const { data: plantas } = await supabase.rpc("picking_plantas");
  if (!((plantas ?? []) as { planta: string }[]).some((p) => p.planta === planta)) return { estado: "error", mensaje: "Esa planta no existe en empleados activos." };
  const { error } = await supabase.from("picking_almacen_plantas").upsert({ almacen, planta }, { onConflict: "almacen,planta", ignoreDuplicates: true });
  if (error) { console.error("No se pudo asignar la planta", error.code, error.message); return { estado: "error", mensaje: ERROR_GUARDAR }; }
  revalidatePath(RUTA);
  return { estado: "ok", mensaje: `${planta} puede recibir en ${almacen}.` };
}

export async function quitarPlanta(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const invalido = await validar();
  if (invalido) return invalido;
  const almacen = String(formData.get("almacen") ?? "");
  const planta = String(formData.get("planta") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("picking_almacen_plantas").delete().eq("almacen", almacen).eq("planta", planta);
  if (error) { console.error("No se pudo quitar la planta", error.code, error.message); return { estado: "error", mensaje: ERROR_GUARDAR }; }
  revalidatePath(RUTA);
  return { estado: "ok", mensaje: `${planta} ya no recibe en ${almacen}.` };
}
