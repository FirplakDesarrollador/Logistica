import { ESTADO_LISTA_TEXTO, type EstadoLista } from "@/lib/picking-traslados/types";

// Estado de un picking. El color acompaña al texto (nunca es el único portador del significado).
export default function ChipLista({ estado }: { estado: EstadoLista }) {
  return <span className={`pk-estado ${estado}`}>{ESTADO_LISTA_TEXTO[estado]}</span>;
}
