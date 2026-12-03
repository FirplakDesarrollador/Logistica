import "server-only";
import { formatDateLong } from "@/lib/format";
import type { LineaSolicitud, Solicitud } from "./types";

// Plantillas HTML de correo. Compatibles con Outlook y Gmail: tablas, estilos en línea, ancho 600 px,
// botones «a prueba de balas» (tabla + enlace), sin CSS externo ni imágenes de fondo.
// Color principal de FIRPLAK: #254153. Logo original servido desde la app (public/brand).

const AZUL = "#254153";
const TEXTO = "#1f2a33";
const SUAVE = "#5a6b6d";
const BORDE = "#d9e0e3";
const VERDE = "#3d6e55";
const ROJO = "#9e4335";

export function escapar(texto: unknown): string {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function urlApp() {
  return (process.env.APP_URL || "https://logistica-livid.vercel.app").trim().replace(/\/+$/, "");
}

const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

function boton(texto: string, href: string, color: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px auto;"><tr>
<td align="center" bgcolor="${color}" style="border-radius:6px;">
<a href="${escapar(href)}" target="_blank" style="display:inline-block;padding:14px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">${escapar(texto)}</a>
</td></tr></table>`;
}

function envoltura(contenido: string, aviso?: string) {
  const logo = `${urlApp()}/brand/firplak-wordmark-negativo.png`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIRPLAK</title></head>
<body style="margin:0;padding:0;background:#f2f4f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f2f4f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${BORDE};border-radius:8px;">
${aviso ? `<tr><td style="background:#fff4d6;padding:10px 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#6b4e12;">${aviso}</td></tr>` : ""}
<tr><td style="background:${AZUL};padding:20px 24px;border-radius:${aviso ? "0" : "8px 8px"} 0 0;"><img src="${escapar(logo)}" width="180" alt="FIRPLAK" style="display:block;width:180px;max-width:60%;height:auto;border:0;"></td></tr>
<tr><td style="padding:28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:${TEXTO};">${contenido}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid ${BORDE};font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${SUAVE};">
Este correo fue generado automáticamente por el sistema de seguimiento de abastecimiento de FIRPLAK S.A. Por favor no responda a este mensaje: use los botones del correo.</td></tr>
</table></td></tr></table></body></html>`;
}

function tablaLineas(lineas: LineaSolicitud[], opciones: { almacen?: boolean; fechaEmision?: boolean } = {}) {
  const th = (t: string, alinear = "left") => `<th align="${alinear}" style="padding:8px 6px;border-bottom:2px solid ${AZUL};font-size:12px;color:${AZUL};text-transform:uppercase;letter-spacing:.03em;">${t}</th>`;
  const td = (t: string, alinear = "left") => `<td align="${alinear}" valign="top" style="padding:8px 6px;border-bottom:1px solid ${BORDE};font-size:13px;color:${TEXTO};">${t}</td>`;
  const filas = lineas.map((l) => `<tr>
${td(`<strong>${escapar(l.numero_oc)}</strong>`)}
${opciones.fechaEmision ? td(escapar(l.fecha_oc ? formatDateLong(l.fecha_oc) : "—")) : ""}
${td(`${escapar(l.codigo_articulo)}<br><span style="color:${SUAVE};">${escapar(l.descripcion ?? "")}</span>`)}
${td(numero.format(l.cantidad), "right")}
${td(numero.format(l.recibido), "right")}
${td(`<strong>${numero.format(l.pendiente)}</strong>`, "right")}
${td(escapar(l.unidad ?? "—"))}
${opciones.almacen ? td(escapar(l.almacen ?? "—")) : ""}
${td(escapar(formatDateLong(l.fecha_entrega)))}
</tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:12px 0 20px 0;font-family:Arial,Helvetica,sans-serif;">
<tr>${th("OC")}${opciones.fechaEmision ? th("Emisión") : ""}${th("Artículo")}${th("Solicitada", "right")}${th("Recibida", "right")}${th("Pendiente", "right")}${th("Unidad")}${opciones.almacen ? th("Almacén") : ""}${th("Entrega")}</tr>
${filas}</table>`;
}

const ocs = (lineas: LineaSolicitud[]) => [...new Set(lineas.map((l) => l.numero_oc))].sort((a, b) => a - b);

export function asuntoSolicitud(plantilla: string, lineas: LineaSolicitud[]) {
  const lista = ocs(lineas);
  const texto = lista.length <= 3 ? lista.join(", ") : `${lista.slice(0, 3).join(", ")} y ${lista.length - 3} más`;
  return plantilla.replace("{oc}", texto);
}

export type GrupoCorreo = { solicitud: Pick<Solicitud, "fecha_entrega">; lineas: LineaSolicitud[]; token: string };

/** Correo al proveedor: una sección por fecha de entrega, cada una con sus dos botones. */
export function correoSolicitud(nombreProveedor: string, grupos: GrupoCorreo[], opciones: { recordatorio: boolean; aviso?: string }) {
  const base = `${urlApp()}/confirmar-entrega`;
  const secciones = grupos.map((g, i) => `
${grupos.length > 1 ? `<h2 style="margin:24px 0 4px 0;font-size:16px;color:${AZUL};">Entrega ${i + 1} de ${grupos.length}: ${escapar(formatDateLong(g.solicitud.fecha_entrega))}</h2>` : ""}
${tablaLineas(g.lineas, { fechaEmision: true })}
<p style="margin:0 0 16px 0;font-size:16px;font-weight:bold;color:${AZUL};text-align:center;">¿Puede realizar la entrega de la mercancía en la fecha programada${grupos.length > 1 ? ` (${escapar(formatDateLong(g.solicitud.fecha_entrega))})` : ""}?</p>
${boton("SÍ, CONFIRMO LA ENTREGA", `${base}/${g.token}?respuesta=si`, VERDE)}
${boton("NO, NECESITO REPROGRAMAR LA ENTREGA", `${base}/${g.token}?respuesta=no`, ROJO)}`).join(`<hr style="border:0;border-top:1px solid ${BORDE};margin:24px 0;">`);
  return envoltura(`
<p style="margin:0 0 16px 0;">Estimado proveedor <strong>${escapar(nombreProveedor)}</strong>:</p>
${opciones.recordatorio ? `<p style="margin:0 0 16px 0;"><strong>Recordatorio:</strong> aún no hemos recibido su confirmación.</p>` : ""}
<p style="margin:0 0 8px 0;">Como parte de nuestro proceso de planificación y seguimiento de abastecimiento, solicitamos confirmar si será posible realizar la entrega de la mercancía correspondiente a las siguientes órdenes de compra en las fechas establecidas.</p>
${secciones}
<p style="margin:24px 0 0 0;">Su confirmación es importante para la planificación de la recepción de materiales y los procesos productivos de FIRPLAK.</p>
<p style="margin:12px 0 0 0;color:${SUAVE};font-size:13px;">Los botones abren una página segura donde debe confirmar su respuesta. ${opciones.recordatorio ? "Este enlace reemplaza los de correos anteriores." : ""}</p>`, opciones.aviso);
}

export type Dato = [string, string];

/** Correo interno (Almacén MP y Compras). */
export function correoInterno(titulo: string, parrafos: string[], datos: Dato[], lineas: LineaSolicitud[], enlace: { texto: string; href: string }, aviso?: string) {
  return envoltura(`
<h1 style="margin:0 0 12px 0;font-size:18px;color:${AZUL};letter-spacing:.02em;">${escapar(titulo)}</h1>
${parrafos.map((p) => `<p style="margin:0 0 12px 0;">${p}</p>`).join("")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;">
${datos.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:${SUAVE};">${escapar(k)}</td><td style="padding:3px 0;color:${TEXTO};font-weight:bold;">${escapar(v)}</td></tr>`).join("")}
</table>
${lineas.length ? tablaLineas(lineas, { almacen: true }) : ""}
${boton(enlace.texto, enlace.href, AZUL)}`, aviso);
}

/** Cuerpo del evento de calendario (Graph lo muestra como HTML). */
export function htmlEvento(s: Pick<Solicitud, "nombre_proveedor">, fecha: string, hora: string | null, lineas: LineaSolicitud[], enlace: string) {
  const lista = ocs(lineas).join(", ");
  return `<p>El proveedor <strong>${escapar(s.nombre_proveedor)}</strong> ha confirmado que realizará la entrega de la mercancía correspondiente a la orden de compra ${escapar(lista)} en la fecha establecida.</p>
<p>Fecha de entrega: <strong>${escapar(formatDateLong(fecha))}</strong><br>Hora estimada: <strong>${escapar(hora ?? "Pendiente de confirmación")}</strong></p>
${tablaLineas(lineas, { almacen: true })}
<p><a href="${escapar(enlace)}">Ver el detalle de la entrega en la plataforma de Logística</a></p>`;
}

export const numeroOcs = ocs;
