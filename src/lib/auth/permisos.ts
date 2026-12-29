// Catálogo de permisos de Logística: «<módulo>.<acción>». Se otorgan a perfiles (logistica.perfil_permisos)
// y los perfiles a personas. Los administradores tienen todos. Ver supabase/migrations/20261203_logistica_permisos.sql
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

export type Acceso = { esAdmin: boolean; perfiles: string[]; permisos: Set<string> };

export const SIN_ACCESO: Acceso = { esAdmin: false, perfiles: [], permisos: new Set() };

export function puede(acceso: Acceso, permiso: string) {
  return acceso.esAdmin || acceso.permisos.has(permiso);
}

/** ¿Puede entrar al módulo? (permiso «<slug>.consultar»). */
export function puedeVerModulo(acceso: Acceso, slug: string) {
  return puede(acceso, `${slug}.consultar`);
}
