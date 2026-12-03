"use server";

import { hoyColombia, esFechaIso } from "@/lib/consulta";
import { trasConfirmacion, trasReprogramacion } from "@/lib/entregas/seguimiento";
import { hashToken, tokenValido } from "@/lib/entregas/token";
import { createServiceClient } from "@/lib/supabase/servicio";

// Respuesta del proveedor. Solo se registra con este POST del formulario (abrir el enlace no cuenta),
// y la base valida token, vigencia y estado en una sola transacción (logistica.entregas_responder).

export type EstadoRespuesta = { estado: "inicial" | "error" | "ok"; respuesta?: "confirma" | "reprograma"; mensaje: string };

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const limpiar = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export async function responder(_previo: EstadoRespuesta, formData: FormData): Promise<EstadoRespuesta> {
  const token = String(formData.get("token") ?? "");
  const respuesta = formData.get("respuesta") === "reprograma" ? "reprograma" : formData.get("respuesta") === "confirma" ? "confirma" : null;
  if (!tokenValido(token) || !respuesta) return { estado: "error", mensaje: "El enlace no es válido. Use el botón del correo más reciente." };

  const hora = limpiar(formData.get("hora"), 5);
  if (hora && (!HORA.test(hora) || hora < "06:00" || hora > "15:00")) return { estado: "error", mensaje: "Elija una hora entre las 6:00 a. m. y las 3:00 p. m., que es el horario de recepción." };
  const observaciones = limpiar(formData.get("observaciones"), 1000);
  const hoy = hoyColombia();
  let nuevaFecha: string | null = null;
  let motivo = "";
  if (respuesta === "reprograma") {
    nuevaFecha = String(formData.get("nuevaFecha") ?? "");
    motivo = limpiar(formData.get("motivo"), 1000);
    if (!esFechaIso(nuevaFecha)) return { estado: "error", mensaje: "Indique la nueva fecha de entrega." };
    if (nuevaFecha < hoy) return { estado: "error", mensaje: "La nueva fecha no puede ser anterior a hoy." };
    if (motivo.length < 3) return { estado: "error", mensaje: "Indique el motivo de la reprogramación." };
  }

  const db = createServiceClient();
  const { data, error } = await db.rpc("entregas_responder", {
    p_hash: hashToken(token), p_respuesta: respuesta, p_hoy: hoy,
    p_nueva_fecha: nuevaFecha, p_hora: hora || null, p_motivo: motivo || null, p_observaciones: observaciones || null,
  });
  if (error) {
    console.error("No se pudo registrar la respuesta del proveedor", error.code, error.message);
    return { estado: "error", mensaje: "No pudimos registrar su respuesta. Intente de nuevo en unos minutos." };
  }
  const r = data as { resultado: string; id?: string };
  switch (r.resultado) {
    case "ok": break;
    case "ya_respondida": return { estado: "error", mensaje: "Esta solicitud ya tiene una respuesta registrada. Si necesita cambiarla, comuníquese con el área de Compras de FIRPLAK." };
    case "expirada": return { estado: "error", mensaje: "El enlace venció. Comuníquese con el área de Compras de FIRPLAK." };
    case "fecha_invalida": return { estado: "error", mensaje: "La nueva fecha no puede ser anterior a hoy." };
    case "motivo_invalido": return { estado: "error", mensaje: "Indique el motivo de la reprogramación." };
    default: return { estado: "error", mensaje: "El enlace no es válido o fue reemplazado por uno más reciente. Use el botón del último correo." };
  }

  // Avisos internos (evento y correos). Si fallan, la respuesta ya quedó guardada y el error queda en el historial.
  try {
    if (respuesta === "confirma") await trasConfirmacion(db, r.id!);
    else await trasReprogramacion(db, r.id!);
  } catch (e) {
    console.error("Respuesta guardada, pero falló un aviso interno", r.id, e instanceof Error ? e.message : e);
  }

  return respuesta === "confirma"
    ? { estado: "ok", respuesta, mensaje: "Gracias por confirmar su entrega. Hemos notificado a nuestro equipo de Almacén de Materia Prima para coordinar la recepción de la mercancía." }
    : { estado: "ok", respuesta, mensaje: "Recibimos su propuesta de nueva fecha. El área de Compras de FIRPLAK la revisará; la fecha de la orden de compra no cambia hasta que sea aprobada." };
}
