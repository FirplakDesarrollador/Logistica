// VAB MP (Visor de Abastecimiento de Materia Prima). Datos de SAP vía reporting-api; ediciones en Supabase.
// Ficha: llm-wiki/excels/vab-mp.md (diseño, sección 4; contrato, sección 6).

export const SLUG = "vab-mp";
export const RUTA = "/vab-mp";
export const TITULO_MODULO = "VAB MP · Visor de Abastecimiento de MP";

export const ESTADOS = [
  "PENDIENTE TOTAL",
  "PENDIENTE PARCIAL",
  "ATRASADA TOTAL",
  "ATRASADA PARCIAL",
  "CUMPLIDA",
  "INCUMPLIDA",
  "CERRADA",
  "REVISAR",
] as const;
export type EstadoVab = (typeof ESTADOS)[number];

export const ESTADO_DESCRIPCION: Record<EstadoVab, string> = {
  "PENDIENTE TOTAL": "Abierta, no ha llegado nada y la fecha de entrega no ha pasado",
  "PENDIENTE PARCIAL": "Abierta, llegó una parte y la fecha de entrega no ha pasado",
  "ATRASADA TOTAL": "Abierta, no ha llegado nada y la fecha de entrega ya pasó",
  "ATRASADA PARCIAL": "Abierta, llegó una parte y la fecha de entrega ya pasó",
  CUMPLIDA: "Cerrada con la última entrega a más tardar en la fecha de entrega",
  INCUMPLIDA: "Cerrada con la última entrega después de la fecha de entrega",
  CERRADA: "Cerrada a mano en SAP por acuerdo con el proveedor, sin entregas",
  REVISAR: "Datos que no encajan en las reglas (p. ej., sin fecha de entrega)",
};

/** Clase CSS del chip de cada estado (app/styles/vab-mp.css). */
export const ESTADO_CLASE: Record<EstadoVab, string> = {
  "PENDIENTE TOTAL": "pendiente",
  "PENDIENTE PARCIAL": "pendiente",
  "ATRASADA TOTAL": "atrasada",
  "ATRASADA PARCIAL": "atrasada",
  CUMPLIDA: "cumplida",
  INCUMPLIDA: "incumplida",
  CERRADA: "cerrada",
  REVISAR: "revisar",
};

/**
 * Regla de cumplimiento (decidida al construir, editable): CUMPLIDA / (CUMPLIDA + INCUMPLIDA + ATRASADAS).
 * Una línea abierta con la fecha de entrega vencida ya no cumplió. PENDIENTE (a tiempo), CERRADA (por acuerdo)
 * y REVISAR no cuentan.
 */
export function cuentaEnCumplimiento(estado: EstadoVab): "cumple" | "incumple" | null {
  if (estado === "CUMPLIDA") return "cumple";
  if (estado === "INCUMPLIDA" || estado === "ATRASADA TOTAL" || estado === "ATRASADA PARCIAL") return "incumple";
  return null;
}

// ── Respuesta de reporting-api (contrato aprobado, sección 6 de la ficha) ──

export type ApiFila = {
  docEntry: number;
  lineNum: number;
  orderNumber: number;
  lineNumber: number;
  supplierCode: string;
  contactCode: number | null;
  orderStatus: string;
  lineStatus: string;
  postingDate: string | null;
  orderDueDate: string | null;
  lineDueDate: string | null;
  itemCode: string;
  itemDescription: string;
  quantity: number;
  conversionFactor: number | null;
  received: number;
  pending: number | null;
  warehouse: string;
  /** POR1.unitMsr (reporting-api desde d4ca7ba; vacío si la API aún no la trae). */
  unitOfMeasure?: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
  orderCloseDate: string | null;
  lineCloseDate: string | null;
  commitmentTime: string | null;
  goodsReceiptDate: string | null;
  state: EstadoVab;
};

export type ApiProveedor = { name: string; email: string | null; contactEmails: string | null };
export type ApiContacto = { supplierCode: string; name: string | null; email: string | null };

export type ApiReporte = {
  loadedAt: string | null;
  today: string;
  rows: ApiFila[];
  suppliers: Record<string, ApiProveedor>;
  contacts: Record<string, ApiContacto>;
};

export type ApiVersion = Omit<ApiFila, "docEntry" | "lineNum"> & {
  supplierName: string;
  contactName: string | null;
  contactEmail: string | null;
  supplierEmail: string | null;
  supplierContactEmails: string | null;
  validFrom: string;
  validTo: string | null;
  changeType: "ALTA" | "CAMBIO";
  closeReason: "CAMBIO" | "NO_APARECE" | null;
  changedFields: string[];
};

export type ApiCumplimientoFila = {
  docEntry: number;
  lineNum: number;
  orderNumber: number;
  lineNumber: number;
  supplierCode: string;
  supplierName: string;
  lineDueDate: string | null;
  lineStatus: string;
  lineCloseDate: string | null;
  quantity: number;
  received: number;
  state: EstadoVab;
  inCurrentSnapshot: boolean;
};

// ── Ediciones (Supabase, schema logistica) ──

export type EstadoManual = {
  docEntry: number;
  lineNum: number;
  estado: EstadoVab;
  motivo: string;
  actualizado: string;
  actualizadoPor: string;
};

export type CorreoProveedorEditado = { correoPrincipal: string | null; correosContactos: string | null; actualizado: string; actualizadoPor: string };
export type CorreoContactoEditado = { codigoProveedor: string; correo: string | null; actualizado: string; actualizadoPor: string };

export type Edicion = {
  id: number;
  tabla: string;
  clave: string;
  referencia: string | null;
  campo: string;
  accion: "FIJAR" | "CAMBIAR" | "QUITAR";
  valorAnterior: string | null;
  valorNuevo: string | null;
  motivo: string | null;
  usuario: string;
  fecha: string;
};

// ── Datos unidos (SAP + ediciones) ──

/** Valor de un correo: el editado en la app si existe, si no el de SAP. */
export type Correo = { valor: string | null; sap: string | null; editado: boolean };

export type Proveedor = {
  codigo: string;
  nombre: string;
  correoPrincipal: Correo;
  correosContactos: Correo;
  editadoPor: string | null;
  editadoEl: string | null;
};

export type Contacto = {
  codigo: number;
  codigoProveedor: string;
  nombre: string | null;
  correo: Correo;
  editadoPor: string | null;
  editadoEl: string | null;
};

export type Linea = ApiFila & {
  /** Estado calculado desde SAP por la API. */
  estadoCalculado: EstadoVab;
  /** Estado que se muestra: el manual si existe, si no el calculado. */
  estado: EstadoVab;
  manual: EstadoManual | null;
  proveedorNombre: string;
};
