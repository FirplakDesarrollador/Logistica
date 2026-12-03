import "server-only";
import type { ApiCumplimientoFila, ApiReporte, ApiVersion } from "./types";

// Cliente de reporting-api (la misma de IndicadoresFirplak). El token solo vive en el servidor.
// Los datos de SAP cambian una vez al día (job de las 11:30), así que se guardan en memoria unos minutos:
// la foto actual pesa ~9 MB y tarda ~2 s; sin caché, cada vista la pediría de nuevo.

const MINUTOS_CACHE = 10;

function configuracion() {
  const url = process.env.REPORTING_API_URL?.trim().replace(/\/+$/, "");
  const token = process.env.REPORTING_API_TOKEN?.trim();
  if (!url || !token) throw new Error("Faltan REPORTING_API_URL o REPORTING_API_TOKEN en el entorno del servidor.");
  return { url, token };
}

async function pedir<T>(ruta: string, parametros: Record<string, string | number | undefined> = {}): Promise<T> {
  const { url, token } = configuracion();
  const destino = new URL(`${url}${ruta}`);
  for (const [clave, valor] of Object.entries(parametros)) if (valor !== undefined && valor !== "") destino.searchParams.set(clave, String(valor));
  const respuesta = await fetch(destino, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
  });
  const cuerpo = (await respuesta.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!respuesta.ok || !cuerpo) throw new Error(`La API de informes respondió ${respuesta.status}${cuerpo?.error ? `: ${cuerpo.error}` : ""}.`);
  return cuerpo;
}

type Entrada<T> = { promesa: Promise<T>; hasta: number };
const cache = new Map<string, Entrada<unknown>>();

/** Pide a la API y reutiliza la respuesta durante unos minutos (también une peticiones simultáneas). */
function conCache<T>(clave: string, leer: () => Promise<T>): Promise<T> {
  const ahora = Date.now();
  const entrada = cache.get(clave) as Entrada<T> | undefined;
  if (entrada && entrada.hasta > ahora) return entrada.promesa;
  const promesa = leer();
  cache.set(clave, { promesa, hasta: ahora + MINUTOS_CACHE * 60_000 });
  promesa.catch(() => cache.delete(clave));
  // Limpieza simple: no guardar indefinidamente periodos de cumplimiento viejos.
  if (cache.size > 50) for (const [k, v] of cache) if (v.hasta <= ahora) cache.delete(k);
  return promesa;
}

export function leerReporte(): Promise<ApiReporte> {
  return conCache("reporte", () => pedir<ApiReporte>("/api/v1/vab-mp"));
}

export async function leerHistorialLinea(docEntry: number, lineNum: number): Promise<ApiVersion[]> {
  const { versions } = await pedir<{ versions: ApiVersion[] }>("/api/v1/vab-mp/historial", { docEntry, lineNum });
  return versions;
}

export function leerCumplimiento(fechaDesde: string, fechaHasta: string): Promise<{ today: string; rows: ApiCumplimientoFila[] }> {
  return conCache(`cumplimiento:${fechaDesde}:${fechaHasta}`, () =>
    pedir<{ today: string; rows: ApiCumplimientoFila[] }>("/api/v1/vab-mp/cumplimiento", { fechaDesde, fechaHasta }),
  );
}

/** Foto actual sin caché (motor de entregas: decide envíos con lo último de SAP) y refresca la caché. */
export function leerReporteFresco(): Promise<ApiReporte> {
  cache.delete("reporte");
  return leerReporte();
}
