// Tipos y constantes de Picking y Traslados (ficha: llm-wiki/excels/picking-traslados.md).

export const RUTA_PICKING = "/picking-traslados";
export const TITULO_PICKING = "Picking y Traslados";

/** Línea abierta de una solicitud de traslado de SAP (InventoryTransferRequests.StockTransferLines). */
export type LineaSolicitud = {
  solicitudEntry: number;
  solicitudNum: number;
  linea: number;
  itemCode: string;
  descripcion: string;
  cantidad: number;
  pendiente: number; // RemainingOpenQuantity
  desde: string;
  hacia: string;
  unidad: string;
};

export type Solicitud = {
  entry: number;
  num: number;
  fecha: string; // AAAA-MM-DD
  vence: string | null;
  desde: string;
  hacia: string;
  comentario: string;
  lineas: LineaSolicitud[]; // solo las abiertas
};

export type Ubicacion = { codigo: string; significado: string; alerta: boolean; orden: number };
export type ArticuloCatalogo = { itemCode: string; pasillo: string | null; pesado: boolean };

/** Línea de picking (una por línea de solicitud) con la foto del catálogo. */
export type LineaPicking = LineaSolicitud & {
  pasillo: string | null;
  pesado: boolean;
  alerta: string | null;
};

/** Artículo consolidado (como la hoja PICKING del Excel: un renglón por artículo con la cantidad sumada). */
export type ArticuloConsolidado = {
  itemCode: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  pasillo: string | null;
  pesado: boolean;
  alerta: string | null;
  lineas: LineaPicking[];
};

export type GrupoPasillo = { pasillo: string | null; significado: string; alerta: boolean; articulos: ArticuloConsolidado[] };

export const ESTADOS_LISTA = ["generada", "separada", "entregada", "anulada"] as const;
export type EstadoLista = (typeof ESTADOS_LISTA)[number];

export const ESTADO_LISTA_TEXTO: Record<EstadoLista, string> = {
  generada: "Por separar",
  separada: "Separado, por entregar",
  entregada: "Entregado",
  anulada: "Anulado",
};

/** Marca que la app pone en Remarks de la lista de picking de SAP; permite encontrarla si una respuesta se pierde. */
export const marcaListaSap = (id: number) => `App Logística · picking ${id}`;

/** Marca de la entrega en el comentario de la transferencia de SAP (para encontrarla si una respuesta se pierde). */
export const marcaEntregaSap = (id: number) => `App Logística · entrega ${id}`;

export type Receptor = { id: number; nombre: string; cargo: string | null; area: string | null; planta: string | null };
