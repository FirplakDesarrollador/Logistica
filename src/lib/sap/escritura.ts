import "server-only";
import { companiaSap } from "./service-layer";

// Escrituras en SAP (skill sap-service-layer-escritura). Aquí solo viven las operaciones aprobadas
// en la ficha del módulo; no hay una función genérica para escribir.
//
// Candado: solo se escribe si la compañía a la que apunta la app (SAP_COMPANY_DB) es exactamente la
// autorizada en SAP_ESCRITURA_COMPANIA. Local: PruebasFirplak. Vercel: vacía hasta que el desarrollador
// apruebe pasar a Firplak_SA.

export function escrituraPermitida(): { permitida: boolean; compania: string; motivo?: string } {
  const compania = companiaSap();
  const autorizada = process.env.SAP_ESCRITURA_COMPANIA?.trim() ?? "";
  if (!autorizada) {
    return { permitida: false, compania, motivo: "Las escrituras en SAP están desactivadas en este entorno (SAP_ESCRITURA_COMPANIA vacía)." };
  }
  if (autorizada !== compania) {
    return {
      permitida: false,
      compania,
      motivo: `Las escrituras solo están autorizadas en ${autorizada} y la app está conectada a ${compania}.`,
    };
  }
  return { permitida: true, compania };
}

/** Lanza un error en español si no se puede escribir. Se llama antes de cada operación. */
export function exigirEscrituraPermitida(): string {
  const r = escrituraPermitida();
  if (!r.permitida) throw new Error(r.motivo);
  return r.compania;
}
