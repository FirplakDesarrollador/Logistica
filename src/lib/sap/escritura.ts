import "server-only";
import { companiaSap, conSesion, errorDeRespuesta, slGet } from "./service-layer.ts";

// Escrituras en SAP (skill sap-service-layer-escritura). Aquí solo viven las operaciones aprobadas
// en la ficha de picking-traslados; no hay una función genérica para escribir.
//
// Candado: solo se escribe si la compañía a la que apunta la app (SAP_COMPANY_DB) es exactamente la
// autorizada en SAP_ESCRITURA_COMPANIA. Mientras se valida el proceso, local y Vercel usan PruebasFirplak
// en las dos; se pasa a Firplak_SA cuando el desarrollador lo apruebe.

/** Validación previa que impidió escribir: SAP no recibió nada. */
export class ErrorValidacion extends Error {
  constructor(mensaje?: string) {
    super(mensaje);
    this.name = "ErrorValidacion";
  }
}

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
  if (!r.permitida) throw new ErrorValidacion(r.motivo);
  return r.compania;
}

// ===== Lectura de apoyo (los datos para escribir se leen de SAP, no del navegador) =====

const OBJETO_SOLICITUD_TRASLADO = 1250000001;
const TOLERANCIA = 1e-6;

export type LineaSolicitudSap = {
  LineNum: number;
  ItemCode: string;
  ItemDescription: string | null;
  Quantity: number;
  RemainingOpenQuantity: number;
  FromWarehouseCode: string;
  WarehouseCode: string;
  LineStatus: string;
  MeasureUnit: string | null;
};

export type SolicitudSap = {
  DocEntry: number;
  DocNum: number;
  FromWarehouse: string;
  ToWarehouse: string;
  DocumentStatus: string;
  StockTransferLines: LineaSolicitudSap[];
};

export async function leerSolicitud(docEntry: number): Promise<SolicitudSap> {
  return slGet<SolicitudSap>(
    `InventoryTransferRequests(${Math.trunc(docEntry)})?$select=DocEntry,DocNum,FromWarehouse,ToWarehouse,DocumentStatus,StockTransferLines`,
  );
}

export type LineaListaSap = {
  LineNumber: number;
  OrderEntry: number;
  OrderRowID: number;
  ReleasedQuantity: number;
  PreviouslyReleasedQuantity: number;
  PickedQuantity: number;
  PickStatus: string;
  BaseObjectType: number;
};

export type ListaPickingSap = {
  Absoluteentry: number;
  Name: string | null;
  PickDate: string;
  Remarks: string | null;
  Status: string;
  PickListsLines: LineaListaSap[];
};

export async function leerListaPicking(absEntry: number): Promise<ListaPickingSap> {
  return slGet<ListaPickingSap>(`PickLists(${Math.trunc(absEntry)})`);
}

function lineaAbierta(sol: SolicitudSap, lineNum: number): LineaSolicitudSap {
  if (sol.DocumentStatus !== "bost_Open") throw new ErrorValidacion(`La solicitud ${sol.DocNum} ya está cerrada en SAP.`);
  const l = sol.StockTransferLines.find((x) => x.LineNum === lineNum);
  if (!l) throw new ErrorValidacion(`La solicitud ${sol.DocNum} no tiene la línea ${lineNum}.`);
  if (l.LineStatus !== "bost_Open") throw new ErrorValidacion(`La línea ${lineNum} de la solicitud ${sol.DocNum} ya está cerrada en SAP.`);
  return l;
}

function cantidadValida(cantidad: number, maximo: number, que: string) {
  if (!Number.isFinite(cantidad) || cantidad <= 0) throw new ErrorValidacion(`Cantidad inválida para ${que}.`);
  if (cantidad > maximo + TOLERANCIA) throw new ErrorValidacion(`La cantidad de ${que} (${cantidad}) supera lo pendiente en SAP (${maximo}).`);
}

// Fecha de hoy en Colombia, no en UTC: desde las 7 p. m. de Colombia, en UTC ya es el día siguiente.
const hoySap = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const corto = (t: string, n: number) => t.trim().slice(0, n);

// ===== Operación 1: crear la lista de picking (liberar para picking) =====

export type LineaParaLiberar = { solicitudEntry: number; linea: number; cantidad: number };

export async function crearListaPicking(datos: {
  recoge: string; // nombre de quien separa (campo Name de SAP)
  observacion: string; // Remarks
  lineas: LineaParaLiberar[];
}): Promise<ListaPickingSap> {
  exigirEscrituraPermitida();
  if (!datos.lineas.length) throw new ErrorValidacion("El picking no tiene líneas.");

  // Validar contra SAP: solicitud y línea abiertas, cantidad <= pendiente.
  const solicitudes = new Map<number, SolicitudSap>();
  for (const l of datos.lineas) {
    if (!solicitudes.has(l.solicitudEntry)) solicitudes.set(l.solicitudEntry, await leerSolicitud(l.solicitudEntry));
    const sol = solicitudes.get(l.solicitudEntry)!;
    const linea = lineaAbierta(sol, l.linea);
    cantidadValida(l.cantidad, linea.RemainingOpenQuantity, `${linea.ItemCode} (solicitud ${sol.DocNum})`);
  }

  const r = await conSesion("POST", "PickLists", {
    cuerpo: {
      PickDate: hoySap(),
      Name: corto(datos.recoge, 150),
      Remarks: corto(datos.observacion, 250),
      PickListsLines: datos.lineas.map((l) => ({
        BaseObjectType: OBJETO_SOLICITUD_TRASLADO,
        OrderEntry: l.solicitudEntry,
        OrderRowID: l.linea,
        ReleasedQuantity: l.cantidad,
      })),
    },
  });
  if (r.status !== 201) throw errorDeRespuesta(r, "crear la lista de picking");
  return r.cuerpo as ListaPickingSap;
}

// ===== Operación 2: efectuar el picking (cantidades recogidas) =====

export async function efectuarPicking(
  absEntry: number,
  recogidas: { lineNumber: number; cantidad: number }[],
): Promise<ListaPickingSap> {
  exigirEscrituraPermitida();
  const lista = await leerListaPicking(absEntry);
  if (lista.Status === "ps_Closed") throw new ErrorValidacion(`La lista de picking ${absEntry} ya está cerrada en SAP.`);
  for (const r of recogidas) {
    const l = lista.PickListsLines.find((x) => x.LineNumber === r.lineNumber);
    if (!l) throw new ErrorValidacion(`La lista de picking ${absEntry} no tiene la línea ${r.lineNumber}.`);
    if (!Number.isFinite(r.cantidad) || r.cantidad < 0) throw new ErrorValidacion(`Cantidad recogida inválida en la línea ${r.lineNumber}.`);
  }

  const r = await conSesion("PATCH", `PickLists(${Math.trunc(absEntry)})`, {
    cuerpo: { PickListsLines: recogidas.map((x) => ({ LineNumber: x.lineNumber, PickedQuantity: x.cantidad })) },
  });
  if (r.status !== 204 && r.status !== 200) throw errorDeRespuesta(r, "efectuar el picking");
  return leerListaPicking(absEntry);
}

// ===== Operación 3: crear la transferencia de stock basada en la solicitud =====

export type TransferenciaSap = { DocEntry: number; DocNum: number };

export async function crearTransferencia(datos: {
  solicitudEntry: number;
  comentario: string;
  lineas: { linea: number; cantidad: number }[];
  fecha?: string; // AAAA-MM-DD; por defecto hoy. Solo para pruebas en una compañía sin tasas de cambio del día.
}): Promise<TransferenciaSap> {
  exigirEscrituraPermitida();
  if (!datos.lineas.length) throw new ErrorValidacion("La transferencia no tiene líneas.");
  const sol = await leerSolicitud(datos.solicitudEntry);

  const lineas = datos.lineas.map((x) => {
    const l = lineaAbierta(sol, x.linea);
    cantidadValida(x.cantidad, l.RemainingOpenQuantity, `${l.ItemCode} (solicitud ${sol.DocNum})`);
    return {
      BaseType: "InventoryTransferRequest",
      BaseEntry: sol.DocEntry,
      BaseLine: l.LineNum,
      ItemCode: l.ItemCode,
      Quantity: x.cantidad,
      FromWarehouseCode: l.FromWarehouseCode,
      WarehouseCode: l.WarehouseCode,
    };
  });

  const fecha = datos.fecha && /^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) ? datos.fecha : hoySap();
  const r = await conSesion("POST", "StockTransfers", {
    cuerpo: {
      DocDate: fecha,
      DueDate: fecha,
      TaxDate: fecha,
      FromWarehouse: sol.FromWarehouse,
      ToWarehouse: sol.ToWarehouse,
      Comments: corto(`Basado en Solicitud de traslado ${sol.DocNum}. ${datos.comentario}`, 250),
      StockTransferLines: lineas,
    },
  });
  if (r.status !== 201) throw errorDeRespuesta(r, "crear la transferencia de stock");
  const doc = r.cuerpo as TransferenciaSap;
  return { DocEntry: doc.DocEntry, DocNum: doc.DocNum };
}

// ===== Operación de apoyo SOLO para pruebas: tasa de cambio del día en la compañía de pruebas =====
// Aprobada por el desarrollador (2026-12-16, opción 2): PruebasFirplak es una copia sin tasas nuevas y SAP no
// crea transferencias sin la tasa del día. La tasa no se inventa: se lee la del mismo día en Firplak_SA
// (solo lectura) y se copia a la compañía de pruebas. Nunca escribe en Firplak_SA.

export const COMPANIA_PRODUCCION = "Firplak_SA";
const MONEDA_TASA = "USD";

type ResultadoTasa = { cargada: boolean; tasa: number; fecha: string };

async function leerTasa(fecha: string, compania?: string): Promise<number | null> {
  const r = await conSesion("POST", "SBOBobService_GetCurrencyRate", { cuerpo: { Currency: MONEDA_TASA, Date: fecha }, compania });
  if (r.status === 200) return Number(r.cuerpo);
  if (r.status === 400) return null; // SAP responde 400 cuando no hay tasa para esa fecha
  throw errorDeRespuesta(r, "leer la tasa de cambio");
}

/** Si la compañía de pruebas no tiene la tasa del día, copia la de Firplak_SA. No hace nada en producción. */
export async function asegurarTasaPruebas(fecha = hoySap()): Promise<ResultadoTasa | null> {
  const compania = exigirEscrituraPermitida();
  if (compania === COMPANIA_PRODUCCION) return null; // en producción la tasa la carga Contabilidad
  const actual = await leerTasa(fecha);
  if (actual !== null) return { cargada: false, tasa: actual, fecha };

  const real = await leerTasa(fecha, COMPANIA_PRODUCCION);
  if (real === null || !Number.isFinite(real) || real <= 0) {
    throw new ErrorValidacion(`Firplak_SA tampoco tiene la tasa del dólar del ${fecha}; no hay una tasa real para copiar a ${compania}.`);
  }
  const r = await conSesion("POST", "SBOBobService_SetCurrencyRate", { cuerpo: { Currency: MONEDA_TASA, Rate: String(real), RateDate: fecha } });
  if (r.status !== 204 && r.status !== 200) throw errorDeRespuesta(r, "cargar la tasa de cambio en la compañía de pruebas");
  return { cargada: true, tasa: real, fecha };
}
