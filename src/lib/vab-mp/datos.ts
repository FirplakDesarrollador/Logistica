import "server-only";
import { textoComparable } from "@/lib/consulta";
import { leerCumplimiento, leerReporte } from "./api";
import { claveLinea, leerCorreosContacto, leerCorreosProveedor, leerEstadosManuales } from "./ediciones";
import { cuentaEnCumplimiento, ESTADOS, type Contacto, type Correo, type EstadoManual, type EstadoVab, type Linea, type Proveedor } from "./types";

// Une los datos de SAP (reporting-api) con las ediciones de Supabase. Los filtros, resúmenes y la paginación
// se hacen aquí, después de aplicar las ediciones, para que un estado editado cuente bien (diseño 4.3).

export type Visor = {
  cargadoEn: string | null;
  hoy: string;
  lineas: Linea[];
  porLinea: Map<string, Linea>;
  proveedores: Map<string, Proveedor>;
  contactos: Map<number, Contacto>;
};

/** Correo vigente: el editado en la app si hay uno (no vacío); vacío o nulo en la edición = se usa el de SAP. */
function correo(sap: string | null, editado: string | null | undefined): Correo {
  const valor = editado?.trim() ? editado.trim() : sap;
  return { sap, valor, editado: Boolean(editado?.trim()) && valor !== sap };
}

export async function cargarVisor(): Promise<Visor> {
  const [reporte, manuales, correosProveedor, correosContacto] = await Promise.all([leerReporte(), leerEstadosManuales(), leerCorreosProveedor(), leerCorreosContacto()]);

  const proveedores = new Map<string, Proveedor>();
  for (const [codigo, p] of Object.entries(reporte.suppliers)) {
    const editado = correosProveedor.get(codigo);
    proveedores.set(codigo, {
      codigo,
      nombre: p.name,
      correoPrincipal: correo(p.email, editado?.correoPrincipal),
      correosContactos: correo(p.contactEmails, editado?.correosContactos),
      editadoPor: editado?.actualizadoPor ?? null,
      editadoEl: editado?.actualizado ?? null,
    });
  }

  const contactos = new Map<number, Contacto>();
  for (const [codigoTexto, c] of Object.entries(reporte.contacts)) {
    const codigo = Number(codigoTexto);
    const editado = correosContacto.get(codigo);
    contactos.set(codigo, {
      codigo,
      codigoProveedor: c.supplierCode,
      nombre: c.name,
      correo: correo(c.email, editado?.correo),
      editadoPor: editado?.actualizadoPor ?? null,
      editadoEl: editado?.actualizado ?? null,
    });
  }

  const lineas: Linea[] = reporte.rows.map((fila) => {
    const manual = manuales.get(claveLinea(fila.docEntry, fila.lineNum)) ?? null;
    return { ...fila, estadoCalculado: fila.state, estado: manual?.estado ?? fila.state, manual, proveedorNombre: proveedores.get(fila.supplierCode)?.nombre ?? fila.supplierCode };
  });

  return {
    cargadoEn: reporte.loadedAt,
    hoy: reporte.today,
    lineas,
    porLinea: new Map(lineas.map((l) => [claveLinea(l.docEntry, l.lineNum), l])),
    proveedores,
    contactos,
  };
}

// ── Filtros del visor ──

export const ABIERTA_CERRADA = ["abiertas", "cerradas"] as const;
export const EDICION = ["editadas", "sin-editar"] as const;

export type FiltrosVisor = {
  q: string;
  proveedor: string;
  estado: EstadoVab | "";
  almacen: string;
  linea: (typeof ABIERTA_CERRADA)[number] | "";
  edicion: (typeof EDICION)[number] | "";
  desde: string;
  hasta: string;
};

export function filtrarLineas(lineas: Linea[], f: FiltrosVisor): Linea[] {
  const q = textoComparable(f.q);
  return lineas.filter((l) => {
    if (q && !(String(l.orderNumber).includes(f.q.trim()) || textoComparable(l.itemCode).includes(q) || textoComparable(l.itemDescription).includes(q) || textoComparable(l.proveedorNombre).includes(q))) return false;
    if (f.proveedor && l.supplierCode !== f.proveedor) return false;
    if (f.estado && l.estado !== f.estado) return false;
    if (f.almacen && l.warehouse !== f.almacen) return false;
    if (f.linea === "abiertas" && l.lineStatus !== "Abierta") return false;
    if (f.linea === "cerradas" && l.lineStatus !== "Cerrada") return false;
    if (f.edicion === "editadas" && !l.manual) return false;
    if (f.edicion === "sin-editar" && l.manual) return false;
    if ((f.desde || f.hasta) && !l.lineDueDate) return false;
    if (f.desde && l.lineDueDate! < f.desde) return false;
    if (f.hasta && l.lineDueDate! > f.hasta) return false;
    return true;
  });
}

/** Orden del visor: primero lo que requiere atención (atrasadas, pendientes), luego por fecha de entrega reciente. */
const PRIORIDAD: Record<EstadoVab, number> = { "ATRASADA TOTAL": 0, "ATRASADA PARCIAL": 1, "PENDIENTE TOTAL": 2, "PENDIENTE PARCIAL": 3, REVISAR: 4, INCUMPLIDA: 5, CUMPLIDA: 6, CERRADA: 7 };
export function ordenarLineas(lineas: Linea[]): Linea[] {
  return [...lineas].sort((a, b) => PRIORIDAD[a.estado] - PRIORIDAD[b.estado] || (b.lineDueDate ?? "").localeCompare(a.lineDueDate ?? "") || a.orderNumber - b.orderNumber || a.lineNumber - b.lineNumber);
}

export function conteoPorEstado(lineas: Linea[]): Record<EstadoVab, number> {
  const conteo = Object.fromEntries(ESTADOS.map((e) => [e, 0])) as Record<EstadoVab, number>;
  for (const l of lineas) conteo[l.estado]++;
  return conteo;
}

// ── Cumplimiento (dos medidas: solo SAP y con ajustes manuales) ──

export type Medida = { cumple: number; incumple: number; porcentaje: number | null };
export type CumplimientoProveedor = { codigo: string; nombre: string; lineas: number; sap: Medida; ajustado: Medida; editadas: number };
export type Cumplimiento = { desde: string; hasta: string; hoy: string; total: CumplimientoProveedor; proveedores: CumplimientoProveedor[] };

function medida(): Medida { return { cumple: 0, incumple: 0, porcentaje: null }; }
function sumar(m: Medida, estado: EstadoVab) {
  const r = cuentaEnCumplimiento(estado);
  if (r === "cumple") m.cumple++;
  else if (r === "incumple") m.incumple++;
}
function cerrar(m: Medida) { m.porcentaje = m.cumple + m.incumple ? m.cumple / (m.cumple + m.incumple) : null; }

export async function calcularCumplimiento(desde: string, hasta: string, manuales?: Map<string, EstadoManual>): Promise<Cumplimiento> {
  const [{ today, rows }, estados] = await Promise.all([leerCumplimiento(desde, hasta), manuales ? Promise.resolve(manuales) : leerEstadosManuales()]);
  const porProveedor = new Map<string, CumplimientoProveedor>();
  const total: CumplimientoProveedor = { codigo: "", nombre: "Todos los proveedores", lineas: 0, sap: medida(), ajustado: medida(), editadas: 0 };
  for (const fila of rows) {
    const manual = estados.get(claveLinea(fila.docEntry, fila.lineNum));
    const ajustado = manual?.estado ?? fila.state;
    let p = porProveedor.get(fila.supplierCode);
    if (!p) { p = { codigo: fila.supplierCode, nombre: fila.supplierName || fila.supplierCode, lineas: 0, sap: medida(), ajustado: medida(), editadas: 0 }; porProveedor.set(fila.supplierCode, p); }
    for (const destino of [p, total]) {
      destino.lineas++;
      if (manual) destino.editadas++;
      sumar(destino.sap, fila.state);
      sumar(destino.ajustado, ajustado);
    }
  }
  const proveedores = [...porProveedor.values()];
  for (const p of [...proveedores, total]) { cerrar(p.sap); cerrar(p.ajustado); }
  // Primero los proveedores con más incumplimientos (lo que pide atención).
  proveedores.sort((a, b) => b.ajustado.incumple - a.ajustado.incumple || (a.ajustado.porcentaje ?? 2) - (b.ajustado.porcentaje ?? 2) || a.nombre.localeCompare(b.nombre, "es"));
  return { desde, hasta, hoy: today, total, proveedores };
}

/** Primer y último día del mes de una fecha AAAA-MM-DD. */
export function mesDe(fecha: string): { desde: string; hasta: string } {
  const [anio, mes] = fecha.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return { desde: `${fecha.slice(0, 7)}-01`, hasta: `${fecha.slice(0, 7)}-${String(ultimo).padStart(2, "0")}` };
}
