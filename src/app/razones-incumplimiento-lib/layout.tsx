import type { ReactNode } from "react";
import { ArchiveRestore, BookOpenText, ClipboardPen, LayoutDashboard, ListChecks, ShieldAlert, StickyNote } from "lucide-react";
import ModuloShell, { type ItemModulo } from "@/components/ModuloShell";
import { RUTA, TITULO_MODULO } from "@/lib/razones-incumplimiento-lib/types";

const REGISTRAR = "razones-incumplimiento-lib.registrar";

const items: ItemModulo[] = [
  { href: RUTA, label: "Resumen", icon: <LayoutDashboard size={17} aria-hidden="true" /> },
  { href: `${RUTA}/registrar`, label: "Registrar orden", icon: <ClipboardPen size={17} aria-hidden="true" />, permiso: REGISTRAR },
  { href: `${RUTA}/ordenes`, label: "Órdenes", icon: <ListChecks size={17} aria-hidden="true" /> },
  { href: `${RUTA}/calidad`, label: "Calidad del registro", icon: <ShieldAlert size={17} aria-hidden="true" /> },
  { href: `${RUTA}/catalogo`, label: "Catálogo de razones", icon: <BookOpenText size={17} aria-hidden="true" /> },
  { href: `${RUTA}/notas`, label: "Notas de revisión", icon: <StickyNote size={17} aria-hidden="true" /> },
  { href: `${RUTA}/eliminadas`, label: "Órdenes eliminadas", icon: <ArchiveRestore size={17} aria-hidden="true" /> },
];

// Layout del módulo: el shell (menú lateral y migas) envuelve todas las vistas, incluido el estado de carga.
export default function ModuloLayout({ children }: { children: ReactNode }) {
  return <ModuloShell permiso="razones-incumplimiento-lib.consultar" grupo="Liberación de órdenes" items={items} titulo={TITULO_MODULO}>{children}</ModuloShell>;
}
