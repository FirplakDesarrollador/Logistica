import { ESTADO_TEXTO, ESTADO_TONO, type EstadoSolicitud } from "@/lib/entregas/types";

export default function ChipEstadoEntrega({ estado }: { estado: EstadoSolicitud }) {
  return <span className={`entregas-estado ${ESTADO_TONO[estado]}`}>{ESTADO_TEXTO[estado]}</span>;
}
