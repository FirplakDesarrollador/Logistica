// Catálogo de permisos de Logística: «<módulo>.<acción>». Se dan a cada persona por módulo y acción
// (logistica.usuario_permisos, desde el 2026-12-29). Los administradores tienen todos. Ver supabase/migrations/20261203_logistica_permisos.sql
// y llm-wiki/decisiones/ADR-003-permisos.md. Al agregar un módulo o una acción, se agrega aquí.

export type DefinicionPermiso = { permiso: string; modulo: string; accion: string; descripcion: string };

export const CATALOGO_PERMISOS: DefinicionPermiso[] = [
  { permiso: "razones-incumplimiento-lib.consultar", modulo: "Razones de incumplimiento de liberación", accion: "Consultar", descripcion: "Ver resumen, órdenes, calidad, catálogo y notas." },
  { permiso: "razones-incumplimiento-lib.registrar", modulo: "Razones de incumplimiento de liberación", accion: "Registrar", descripcion: "Registrar, editar, eliminar y restaurar órdenes." },
  { permiso: "vab-mp.consultar", modulo: "VAB MP", accion: "Consultar", descripcion: "Ver visor, cumplimiento, proveedores e historial." },
  { permiso: "vab-mp.editar", modulo: "VAB MP", accion: "Editar", descripcion: "Fijar estados manuales y editar correos de proveedores y contactos." },
  { permiso: "entregas.consultar", modulo: "Seguimiento de entregas", accion: "Consultar", descripcion: "Ver solicitudes, calendario de recepción e indicadores." },
  { permiso: "entregas.aprobar", modulo: "Seguimiento de entregas", accion: "Aprobar", descripcion: "Aprobar o rechazar reprogramaciones y reenviar solicitudes." },
  { permiso: "entregas.configurar", modulo: "Seguimiento de entregas", accion: "Configurar", descripcion: "Editar tiempos de proveedores y la configuración del envío automático." },
  { permiso: "picking-traslados.consultar", modulo: "Picking y Traslados", accion: "Consultar", descripcion: "Ver solicitudes, pickings, entregas, historial y catálogo de pasillos." },
  { permiso: "picking-traslados.separar", modulo: "Picking y Traslados", accion: "Separar", descripcion: "Generar el picking y confirmar lo separado (crea y efectúa la lista de picking en SAP)." },
  { permiso: "picking-traslados.entregar", modulo: "Picking y Traslados", accion: "Entregar", descripcion: "Registrar la entrega con la firma de quien recibe (crea la transferencia de stock en SAP)." },
  { permiso: "picking-traslados.pasillos", modulo: "Picking y Traslados", accion: "Pasillos", descripcion: "Editar el catálogo de pasillos y MP pesadas." },
];

export const PERMISOS_VALIDOS = new Set(CATALOGO_PERMISOS.map((p) => p.permiso));

export type Acceso = { esAdmin: boolean; permisos: Set<string> };

export const SIN_ACCESO: Acceso = { esAdmin: false, permisos: new Set() };

/** Módulos del catálogo con sus acciones, en orden (para la pantalla de permisos). */
export const PERMISOS_POR_MODULO = CATALOGO_PERMISOS.reduce<{ modulo: string; permisos: DefinicionPermiso[] }[]>((acc, p) => {
  const grupo = acc.find((g) => g.modulo === p.modulo);
  if (grupo) grupo.permisos.push(p);
  else acc.push({ modulo: p.modulo, permisos: [p] });
  return acc;
}, []);

/** Permiso para entrar a un módulo: el «.consultar» del mismo prefijo. */
export const permisoConsultar = (permiso: string) => `${permiso.split(".")[0]}.consultar`;

export function puede(acceso: Acceso, permiso: string) {
  return acceso.esAdmin || acceso.permisos.has(permiso);
}

/** ¿Puede entrar al módulo? (permiso «<slug>.consultar»). */
export function puedeVerModulo(acceso: Acceso, slug: string) {
  return puede(acceso, `${slug}.consultar`);
}
