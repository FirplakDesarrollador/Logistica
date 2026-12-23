import "server-only";
import { companiaSap, slGet, slGetTodo } from "@/lib/sap/service-layer.ts";
import type { LineaSolicitud, Solicitud } from "./types";

// Lecturas de SAP del módulo (skill sap-service-layer-lectura). Las solicitudes abiertas pesan ~4 MB y tardan
// ~3 s, así que se guardan 60 s en memoria del servidor (y se unen peticiones simultáneas). Antes de escribir
// en SAP, escritura.ts vuelve a leer la solicitud sin caché.

const SEGUNDOS_CACHE = 60;

type LineaSap = {
  LineNum: number; ItemCode: string; ItemDescription: string | null; Quantity: number; RemainingOpenQuantity: number;
  FromWarehouseCode: string; WarehouseCode: string; LineStatus: string; MeasureUnit: string | null;
};
type SolicitudSap = {
  DocEntry: number; DocNum: number; DocDate: string; DueDate: string | null; FromWarehouse: string; ToWarehouse: string;
  Comments: string | null; StockTransferLines: LineaSap[];
};

const fecha = (v: string | null) => (v ? v.slice(0, 10) : null);

function aSolicitud(s: SolicitudSap): Solicitud {
  const lineas: LineaSolicitud[] = s.StockTransferLines
    .filter((l) => l.LineStatus === "bost_Open" && l.RemainingOpenQuantity > 0)
    .map((l) => ({
      solicitudEntry: s.DocEntry,
      solicitudNum: s.DocNum,
      linea: l.LineNum,
      itemCode: l.ItemCode,
      descripcion: l.ItemDescription ?? "",
      cantidad: l.Quantity,
      pendiente: l.RemainingOpenQuantity,
      desde: l.FromWarehouseCode,
      hacia: l.WarehouseCode,
      unidad: l.MeasureUnit ?? "",
    }));
  return {
    entry: s.DocEntry, num: s.DocNum, fecha: fecha(s.DocDate) ?? "", vence: fecha(s.DueDate),
    desde: s.FromWarehouse, hacia: s.ToWarehouse, comentario: (s.Comments ?? "").trim(), lineas,
  };
}

let cache: { compania: string; hasta: number; promesa: Promise<Solicitud[]> } | null = null;

/** Solicitudes de traslado abiertas (todas las bodegas), con sus líneas abiertas; las más recientes primero. */
export function solicitudesAbiertas(forzar = false): Promise<Solicitud[]> {
  const compania = companiaSap();
  const ahora = Date.now();
  if (!forzar && cache && cache.compania === compania && cache.hasta > ahora) return cache.promesa;
  const promesa = slGetTodo<SolicitudSap>(
    "InventoryTransferRequests?$select=DocEntry,DocNum,DocDate,DueDate,FromWarehouse,ToWarehouse,Comments,StockTransferLines" +
      "&$filter=DocumentStatus eq 'bost_Open'&$orderby=DocEntry desc",
    { tamPagina: 100, maxPaginas: 30 },
  ).then((filas) => filas.map(aSolicitud).filter((s) => s.lineas.length > 0));
  cache = { compania, hasta: ahora + SEGUNDOS_CACHE * 1000, promesa };
  promesa.catch(() => { if (cache?.promesa === promesa) cache = null; });
  return promesa;
}

/** Olvida la caché (después de escribir en SAP). */
export function olvidarSolicitudes() {
  cache = null;
}

/** Busca en SAP una lista de picking creada por la app (por la marca en Remarks), para no duplicarla si una respuesta se perdió. */
export async function buscarListaPorMarca(marca: string, desde: string): Promise<number | null> {
  const r = await slGet<{ value: { Absoluteentry: number; Remarks: string | null }[] }>(
    `PickLists?$select=Absoluteentry,Remarks&$filter=PickDate ge '${desde}'&$orderby=Absoluteentry desc&$top=200`,
  );
  return r.value.find((p) => (p.Remarks ?? "").trim() === marca)?.Absoluteentry ?? null;
}

/** Busca una transferencia creada por la app para una entrega y solicitud (por el comentario), desde una fecha. */
export async function buscarTransferenciaPorMarca(marca: string, solicitudNum: number, desde: string): Promise<{ DocEntry: number; DocNum: number } | null> {
  const r = await slGet<{ value: { DocEntry: number; DocNum: number; Comments: string | null }[] }>(
    `StockTransfers?$select=DocEntry,DocNum,Comments&$filter=DocDate ge '${desde}'&$orderby=DocEntry desc&$top=500`,
  );
  const t = r.value.find((d) => (d.Comments ?? "").includes(marca) && (d.Comments ?? "").includes(`Solicitud de traslado ${solicitudNum}.`));
  return t ? { DocEntry: t.DocEntry, DocNum: t.DocNum } : null;
}

let almacenes: { compania: string; hasta: number; promesa: Promise<{ codigo: string; nombre: string; activo: boolean }[]> } | null = null;

/** Almacenes de SAP (código y nombre); cambian poco, se guardan 10 minutos. */
export function almacenesSap(): Promise<{ codigo: string; nombre: string; activo: boolean }[]> {
  const compania = companiaSap();
  if (almacenes && almacenes.compania === compania && almacenes.hasta > Date.now()) return almacenes.promesa;
  const promesa = slGetTodo<{ WarehouseCode: string; WarehouseName: string; Inactive: string }>("Warehouses?$select=WarehouseCode,WarehouseName,Inactive")
    .then((f) => f.map((w) => ({ codigo: w.WarehouseCode, nombre: w.WarehouseName, activo: w.Inactive !== "tYES" })).sort((a, b) => a.codigo.localeCompare(b.codigo)));
  almacenes = { compania, hasta: Date.now() + 10 * 60_000, promesa };
  promesa.catch(() => { if (almacenes?.promesa === promesa) almacenes = null; });
  return promesa;
}

/**
 * Stock en almacén (InStock) de cada artículo, sin caché. Clave `ItemCode|Almacén`.
 * SAP no deja liberar al picking más de lo que hay en el almacén de origen («Released quantity exceeds
 * available quantity»), así que se revisa antes de crear la lista. SAP sigue siendo quien decide.
 */
export async function stockEnAlmacenes(items: string[]): Promise<Map<string, number>> {
  const stock = new Map<string, number>();
  const unicos = [...new Set(items)];
  for (let i = 0; i < unicos.length; i += 20) {
    const filtro = unicos.slice(i, i + 20).map((c) => `ItemCode eq '${c.replace(/'/g, "''")}'`).join(" or ");
    const filas = await slGetTodo<{ ItemCode: string; ItemWarehouseInfoCollection: { WarehouseCode: string; InStock: number }[] }>(
      `Items?$select=ItemCode,ItemWarehouseInfoCollection&$filter=${encodeURIComponent(filtro)}`, { tamPagina: 20 });
    for (const f of filas) for (const w of f.ItemWarehouseInfoCollection ?? []) stock.set(`${f.ItemCode}|${w.WarehouseCode}`, Number(w.InStock) || 0);
  }
  return stock;
}
