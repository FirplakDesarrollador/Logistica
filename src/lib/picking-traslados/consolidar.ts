import type { ArticuloCatalogo, ArticuloConsolidado, GrupoPasillo, LineaPicking, LineaSolicitud, Ubicacion } from "./types";

// Reglas de la hoja PICKING del Excel (ficha, sección 2):
// - Artículos únicos de las solicitudes y cantidad total por artículo (Macro1 + SUMIF de QUERY!E).
// - PESADO si el artículo está en la lista de MP pesadas (Hoja1).
// - Pasillo desde el catálogo (antes VLOOKUP a TOTAL MP).
// Decisión: un artículo sin pasillo o con un código de alerta (NC O NE, P) se muestra con alerta, no se bloquea.

export function alertaDe(pasillo: string | null, ubicaciones: Map<string, Ubicacion>): string | null {
  if (!pasillo) return "Sin pasillo en el catálogo";
  const u = ubicaciones.get(pasillo);
  if (!u) return `Código de pasillo desconocido: ${pasillo}`;
  return u.alerta ? u.significado : null;
}

export function aLineasPicking(
  lineas: LineaSolicitud[],
  catalogo: Map<string, ArticuloCatalogo>,
  ubicaciones: Map<string, Ubicacion>,
): LineaPicking[] {
  return lineas.map((l) => {
    const art = catalogo.get(l.itemCode);
    const pasillo = art?.pasillo ?? null;
    return { ...l, pasillo, pesado: art?.pesado ?? false, alerta: alertaDe(pasillo, ubicaciones) };
  });
}

/** Un renglón por artículo (y unidad) con la cantidad pendiente sumada, agrupado por pasillo en el orden del catálogo. */
export function consolidarPorPasillo(lineas: LineaPicking[], ubicaciones: Map<string, Ubicacion>): GrupoPasillo[] {
  const porArticulo = new Map<string, ArticuloConsolidado>();
  for (const l of lineas) {
    const clave = `${l.itemCode}|${l.unidad}`;
    const a = porArticulo.get(clave);
    if (a) {
      a.cantidad += l.pendiente;
      a.lineas.push(l);
    } else {
      porArticulo.set(clave, {
        itemCode: l.itemCode, descripcion: l.descripcion, unidad: l.unidad, cantidad: l.pendiente,
        pasillo: l.pasillo, pesado: l.pesado, alerta: l.alerta, lineas: [l],
      });
    }
  }

  const grupos = new Map<string, GrupoPasillo>();
  for (const a of porArticulo.values()) {
    const clave = a.pasillo ?? "";
    let g = grupos.get(clave);
    if (!g) {
      const u = a.pasillo ? ubicaciones.get(a.pasillo) : undefined;
      g = { pasillo: a.pasillo, significado: u?.significado ?? "Sin pasillo", alerta: a.alerta !== null, articulos: [] };
      grupos.set(clave, g);
    }
    g.articulos.push(a);
  }

  const orden = (g: GrupoPasillo) => (g.pasillo ? ubicaciones.get(g.pasillo)?.orden ?? 500 : 1000);
  return [...grupos.values()]
    .map((g) => ({ ...g, articulos: g.articulos.sort((x, y) => x.itemCode.localeCompare(y.itemCode)) }))
    .sort((a, b) => orden(a) - orden(b) || String(a.pasillo).localeCompare(String(b.pasillo)));
}

/**
 * Reparte la cantidad separada de un artículo entre sus líneas de solicitud, en orden (solicitud más antigua
 * primero), sin pasar lo pendiente de cada línea. Devuelve la cantidad por línea.
 */
export function repartirSeparado(lineas: { id: number; pendiente: number }[], separado: number): Map<number, number> {
  const r = new Map<number, number>();
  let resto = Math.max(0, separado);
  for (const l of lineas) {
    const q = Math.min(l.pendiente, resto);
    r.set(l.id, redondear(q));
    resto -= q;
  }
  return r;
}

export const redondear = (n: number) => Math.round(n * 1e6) / 1e6;

export type FaltaStock = { itemCode: string; descripcion: string; unidad: string; almacen: string; pendiente: number; hay: number; liberado: number; solicitudes: number[] };

/**
 * Liberar solo lo que haya (decisión del desarrollador, 2026-12-29). SAP no deja liberar al picking más de lo
 * que hay en el almacén de origen, así que cada línea toma lo disponible, primero la solicitud más antigua.
 * Las líneas sin nada disponible quedan por fuera (siguen libres para otro picking).
 * `stock` viene de stockEnAlmacenes (clave `ItemCode|Almacén`).
 */
export function limitarAlStock<T extends LineaSolicitud>(lineas: T[], stock: Map<string, number>): { lineas: (T & { pendienteSap: number })[]; faltan: FaltaStock[] } {
  const resto = new Map<string, number>();
  const liberado = new Map<T, number>();
  const orden = [...lineas].sort((a, b) => a.solicitudEntry - b.solicitudEntry || a.linea - b.linea);
  for (const l of orden) {
    const k = `${l.itemCode}|${l.desde}`;
    const hay = resto.get(k) ?? Math.max(0, stock.get(k) ?? 0);
    const q = redondear(Math.min(l.pendiente, hay));
    liberado.set(l, q);
    resto.set(k, redondear(hay - q));
  }
  const faltan = new Map<string, FaltaStock>();
  for (const l of lineas) {
    const q = liberado.get(l) ?? 0;
    const k = `${l.itemCode}|${l.unidad}|${l.desde}`;
    const f = faltan.get(k) ?? { itemCode: l.itemCode, descripcion: l.descripcion, unidad: l.unidad, almacen: l.desde, pendiente: 0, hay: Math.max(0, stock.get(`${l.itemCode}|${l.desde}`) ?? 0), liberado: 0, solicitudes: [] };
    f.pendiente = redondear(f.pendiente + l.pendiente);
    f.liberado = redondear(f.liberado + q);
    if (!f.solicitudes.includes(l.solicitudNum)) f.solicitudes.push(l.solicitudNum);
    faltan.set(k, f);
  }
  return {
    lineas: lineas.filter((l) => (liberado.get(l) ?? 0) > 0).map((l) => ({ ...l, pendienteSap: l.pendiente, pendiente: liberado.get(l) ?? 0 })),
    faltan: [...faltan.values()].filter((f) => f.liberado < f.pendiente).sort((a, b) => a.itemCode.localeCompare(b.itemCode)),
  };
}
