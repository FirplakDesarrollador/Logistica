import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Firma de quien recibe: PNG cifrado con AES-256-GCM en el servidor (clave FIRMAS_CLAVE, 32 bytes en base64).
// En la base solo queda el cifrado (bytea). Formato: versión(1) | iv(12) | tag(16) | datos.
// Decisión del desarrollador (2026-12-16): sin PDF ni actas; la firma se descifra para mostrarla en la app.

const VERSION = 1;
const MAX_PNG = 400 * 1024; // la firma reducida a ~600 px pesa unos pocos KB
const PNG_MAGIA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function clave(): Buffer {
  const k = Buffer.from(process.env.FIRMAS_CLAVE?.trim() ?? "", "base64");
  if (k.length !== 32) throw new Error("FIRMAS_CLAVE no está configurada (32 bytes en base64).");
  return k;
}

/** Valida un data URL PNG que viene del navegador y devuelve los bytes. */
export function pngDesdeDataUrl(dataUrl: string): Buffer {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!m) throw new Error("La firma no es una imagen válida.");
  const png = Buffer.from(m[1], "base64");
  if (png.length < 100 || png.length > MAX_PNG) throw new Error("La firma no tiene un tamaño válido.");
  if (!png.subarray(0, 8).equals(PNG_MAGIA)) throw new Error("La firma no es una imagen PNG.");
  return png;
}

export function cifrarFirma(png: Buffer): Buffer {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", clave(), iv);
  const datos = Buffer.concat([cifrador.update(png), cifrador.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cifrador.getAuthTag(), datos]);
}

export function descifrarFirma(cifrada: Buffer): Buffer {
  if (cifrada[0] !== VERSION) throw new Error("Versión de firma desconocida.");
  const iv = cifrada.subarray(1, 13);
  const tag = cifrada.subarray(13, 29);
  const descifrador = createDecipheriv("aes-256-gcm", clave(), iv);
  descifrador.setAuthTag(tag);
  return Buffer.concat([descifrador.update(cifrada.subarray(29)), descifrador.final()]);
}

/** bytea de PostgREST: se envía y se recibe como texto hexadecimal «\x…». */
export const aBytea = (b: Buffer) => `\\x${b.toString("hex")}`;
export const desdeBytea = (t: string) => Buffer.from(t.startsWith("\\x") ? t.slice(2) : t, "hex");
