import { sumarDias } from "@/lib/consulta";

// Días calendario o hábiles (lunes a viernes sin festivos de Colombia). Fechas ISO AAAA-MM-DD en UTC
// para no depender de la zona horaria del servidor.

function iso(fecha: Date) {
  return fecha.toISOString().slice(0, 10);
}

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher). */
function pascua(anio: number): Date {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(anio, mes - 1, dia));
}

/** Traslado al lunes siguiente (Ley 51 de 1983, «Ley Emiliani»). */
function alLunes(fecha: Date): Date {
  const d = new Date(fecha);
  const dia = d.getUTCDay();
  if (dia !== 1) d.setUTCDate(d.getUTCDate() + ((8 - dia) % 7));
  return d;
}

const cache = new Map<number, Set<string>>();

/** Festivos de Colombia del año. */
export function festivosColombia(anio: number): Set<string> {
  const guardado = cache.get(anio);
  if (guardado) return guardado;
  const fija = (mes: number, dia: number) => new Date(Date.UTC(anio, mes - 1, dia));
  const p = pascua(anio);
  const desdePascua = (dias: number) => { const d = new Date(p); d.setUTCDate(d.getUTCDate() + dias); return d; };
  const fechas = [
    fija(1, 1), fija(5, 1), fija(7, 20), fija(8, 7), fija(12, 8), fija(12, 25),
    alLunes(fija(1, 6)), alLunes(fija(3, 19)), alLunes(fija(6, 29)), alLunes(fija(8, 15)),
    alLunes(fija(10, 12)), alLunes(fija(11, 1)), alLunes(fija(11, 11)),
    desdePascua(-3), desdePascua(-2),                 // Jueves y Viernes Santo
    alLunes(desdePascua(39)),                          // Ascensión
    alLunes(desdePascua(60)),                          // Corpus Christi
    alLunes(desdePascua(68)),                          // Sagrado Corazón
  ];
  const conjunto = new Set(fechas.map(iso));
  cache.set(anio, conjunto);
  return conjunto;
}

export function esHabil(fechaIso: string): boolean {
  const d = new Date(`${fechaIso}T00:00:00Z`);
  const dia = d.getUTCDay();
  return dia !== 0 && dia !== 6 && !festivosColombia(d.getUTCFullYear()).has(fechaIso);
}

/** Resta días (calendario u hábiles) a una fecha. Con hábiles, el resultado siempre cae en día hábil. */
export function restarDias(fechaIso: string, dias: number, tipo: "calendario" | "habiles"): string {
  if (tipo === "calendario") return sumarDias(fechaIso, -dias);
  let fecha = fechaIso;
  let restantes = dias;
  while (restantes > 0) {
    fecha = sumarDias(fecha, -1);
    if (esHabil(fecha)) restantes--;
  }
  while (!esHabil(fecha)) fecha = sumarDias(fecha, -1);
  return fecha;
}

/** Suma días (calendario u hábiles); se usa para la fecha estimada con el Lead Time. */
export function sumarDiasTipo(fechaIso: string, dias: number, tipo: "calendario" | "habiles"): string {
  if (tipo === "calendario") return sumarDias(fechaIso, dias);
  let fecha = fechaIso;
  let restantes = dias;
  while (restantes > 0) {
    fecha = sumarDias(fecha, 1);
    if (esHabil(fecha)) restantes--;
  }
  return fecha;
}

/** Días calendario entre dos fechas (b − a). */
export function diferenciaDias(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Hora actual en Colombia como «HH:MM». */
export function horaColombia(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
