// Seguimiento de entregas de proveedores (confirmación automática de entregas del VAB MP).
// Tablas: supabase/migrations/20261203_logistica_entregas.sql. Ficha: llm-wiki/excels/vab-mp.md, sección 10.

export const RUTA_ENTREGAS = "/vab-mp/entregas";
export const TITULO_ENTREGAS = "Seguimiento de entregas de proveedores";

export const ESTADOS_SOLICITUD = [
  "pendiente_notificacion",
  "notificacion_enviada",
  "entrega_confirmada",
  "reprogramacion_solicitada",
  "reprogramacion_aprobada",
  "reprogramacion_rechazada",
  "sin_confirmacion",
  "entrega_vencida",
  "entrega_parcial",
  "entrega_completada",
  "cancelada",
  "error_notificacion",
] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

export const ESTADO_TEXTO: Record<EstadoSolicitud, string> = {
  pendiente_notificacion: "Pendiente de notificación",
  notificacion_enviada: "Pendiente de confirmación",
  entrega_confirmada: "Entrega confirmada",
  reprogramacion_solicitada: "Reprogramación solicitada",
  reprogramacion_aprobada: "Reprogramación aprobada",
  reprogramacion_rechazada: "Reprogramación rechazada",
  sin_confirmacion: "Sin confirmación",
  entrega_vencida: "Entrega vencida",
  entrega_parcial: "Entrega parcial",
  entrega_completada: "Entrega completada",
  cancelada: "Cancelada",
  error_notificacion: "Error de notificación",
};

/** Colores del requerimiento: verde confirmada, amarillo pendiente, naranja reprogramación, rojo vencida/sin confirmación, azul completada, gris cancelada. */
export const ESTADO_TONO: Record<EstadoSolicitud, "verde" | "amarillo" | "naranja" | "rojo" | "azul" | "gris"> = {
  pendiente_notificacion: "amarillo",
  notificacion_enviada: "amarillo",
  entrega_confirmada: "verde",
  reprogramacion_solicitada: "naranja",
  reprogramacion_aprobada: "verde",
  reprogramacion_rechazada: "rojo",
  sin_confirmacion: "rojo",
  entrega_vencida: "rojo",
  entrega_parcial: "azul",
  entrega_completada: "azul",
  cancelada: "gris",
  error_notificacion: "rojo",
};

/** Estados en los que la solicitud sigue viva (el motor la revisa contra SAP). */
export const ESTADOS_ACTIVOS: EstadoSolicitud[] = [
  "pendiente_notificacion", "notificacion_enviada", "entrega_confirmada", "reprogramacion_solicitada",
  "reprogramacion_aprobada", "reprogramacion_rechazada", "sin_confirmacion", "entrega_vencida", "entrega_parcial", "error_notificacion",
];

/** Estados en los que el proveedor todavía puede responder por el enlace. */
export const ESTADOS_RESPONDIBLES: EstadoSolicitud[] = ["notificacion_enviada"];

export type ConfigEntregas = {
  correo_remitente: string | null;
  cuenta_organizadora: string | null;
  correo_almacen_mp: string | null;
  correos_compras: string[];
  hora_ejecucion: string;
  zona_horaria: string;
  tipo_dias: "calendario" | "habiles";
  vigencia_enlace_dias: number;
  recordatorio_horas: number;
  max_recordatorios: number;
  avisar_compras_sin_respuesta: boolean;
  usar_fecha_estimada: boolean;
  duracion_evento_min: number;
  hora_evento_defecto: string | null;
  correos_activos: boolean;
  eventos_activos: boolean;
  teams_activo: boolean;
  modo_pruebas: boolean;
  correos_prueba: string[];
  asunto_plantilla: string;
  actualizado_por: string;
  actualizado_el: string;
};

export type ProveedorEntregas = {
  id: number;
  codigo_proveedor: string | null;
  nombre: string;
  lead_time_dias: number | null;
  aviso_dias: number | null;
  notificaciones_activas: boolean;
  origen: string;
  observacion: string | null;
  actualizado_por: string;
  actualizado_el: string;
};

export type Solicitud = {
  id: string;
  codigo_proveedor: string;
  nombre_proveedor: string;
  destinatario: string;
  fecha_entrega: string;
  fecha_estimada: boolean;
  fecha_notificacion: string;
  estado: EstadoSolicitud;
  token_expira: string | null;
  enviado_el: string | null;
  recordatorios: number;
  ultimo_recordatorio_el: string | null;
  respondido_el: string | null;
  respuesta: "confirma" | "reprograma" | null;
  fecha_confirmada: string | null;
  hora_estimada: string | null;
  nueva_fecha_propuesta: string | null;
  motivo_reprogramacion: string | null;
  observaciones: string | null;
  diferencia_dias: number | null;
  decidido_por: string | null;
  decidido_el: string | null;
  comentario_decision: string | null;
  evento_id: string | null;
  evento_link: string | null;
  creado_el: string;
  actualizado_el: string;
};

export type LineaSolicitud = {
  solicitud_id: string;
  doc_entry: number;
  line_num: number;
  numero_oc: number;
  numero_linea: number;
  fecha_oc: string | null;
  codigo_articulo: string;
  descripcion: string | null;
  cantidad: number;
  recibido: number;
  pendiente: number;
  unidad: string | null;
  almacen: string | null;
  fecha_entrega: string;
  estado_linea: "pendiente" | "parcial" | "completada" | "cancelada" | "cambiada";
};

export const COLUMNAS_SOLICITUD =
  "id, codigo_proveedor, nombre_proveedor, destinatario, fecha_entrega, fecha_estimada, fecha_notificacion, estado, token_expira, enviado_el, recordatorios, ultimo_recordatorio_el, respondido_el, respuesta, fecha_confirmada, hora_estimada, nueva_fecha_propuesta, motivo_reprogramacion, observaciones, diferencia_dias, decidido_por, decidido_el, comentario_decision, evento_id, evento_link, creado_el, actualizado_el";

export const COLUMNAS_LINEA =
  "solicitud_id, doc_entry, line_num, numero_oc, numero_linea, fecha_oc, codigo_articulo, descripcion, cantidad, recibido, pendiente, unidad, almacen, fecha_entrega, estado_linea";

/** Fecha que cuenta para el calendario: la confirmada (o aprobada) si existe; si no, la programada. */
export function fechaVigente(s: Pick<Solicitud, "fecha_confirmada" | "fecha_entrega">) {
  return s.fecha_confirmada ?? s.fecha_entrega;
}
