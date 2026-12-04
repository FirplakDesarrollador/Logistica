import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Enlaces del proveedor: 32 bytes aleatorios (256 bits) en base64url. En la base solo se guarda el SHA-256,
// así que una copia de la base no permite responder por nadie.

export function nuevoToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

/** Hash en formato bytea de Postgres («\x…») para guardar y buscar. */
export function hashToken(token: string): string {
  return `\\x${createHash("sha256").update(token, "utf8").digest("hex")}`;
}

export function tokenValido(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
