import type { ReactNode } from "react";
import { ArrowRightLeft } from "lucide-react";
import ModuloShell from "@/components/ModuloShell";

export const RUTA_PICKING = "/picking-traslados";
export const TITULO_PICKING = "Picking y Traslados";

// Módulo en desarrollo: mismo shell que los demás módulos; las vistas se agregan cuando se migre su Excel.
export default function PickingLayout({ children }: { children: ReactNode }) {
  return (
    <ModuloShell permiso="picking-traslados.consultar" grupo={TITULO_PICKING} titulo={TITULO_PICKING}
      items={[{ href: RUTA_PICKING, label: "Picking y traslados", icon: <ArrowRightLeft size={17} aria-hidden="true" /> }]}>
      {children}
    </ModuloShell>
  );
}
