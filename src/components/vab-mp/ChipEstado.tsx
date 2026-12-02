import { PencilLine } from "lucide-react";
import { ESTADO_CLASE, ESTADO_DESCRIPCION, type EstadoVab } from "@/lib/vab-mp/types";

// Chip del estado de una línea. El color acompaña al texto (nunca es el único portador del significado).
// `manual` marca con ✎ los estados fijados a mano.
export default function ChipEstado({ estado, manual = false }: { estado: EstadoVab; manual?: boolean }) {
  return (
    <span className={`vab-estado ${ESTADO_CLASE[estado]}`} title={`${ESTADO_DESCRIPCION[estado]}${manual ? " · Fijado a mano" : ""}`}>
      {estado}
      {manual ? <PencilLine size={12} aria-label="fijado a mano" /> : null}
    </span>
  );
}
