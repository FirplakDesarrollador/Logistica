import type { ReactNode } from "react";
import { ClipboardList, PackageSearch } from "lucide-react";
import ModuloShell, { type ItemModulo } from "@/components/ModuloShell";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

const items: ItemModulo[] = [
  { href: RUTA_PICKING, label: "Solicitudes de traslado", icon: <PackageSearch size={17} aria-hidden="true" /> },
  { href: `${RUTA_PICKING}/picking`, label: "Pickings", icon: <ClipboardList size={17} aria-hidden="true" /> },
];

export default function PickingLayout({ children }: { children: ReactNode }) {
  return <ModuloShell permiso="picking-traslados.consultar" grupo={TITULO_PICKING} titulo={TITULO_PICKING} items={items}>{children}</ModuloShell>;
}
