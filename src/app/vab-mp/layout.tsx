import type { ReactNode } from "react";
import { CalendarRange, History, LayoutDashboard, ListChecks, Mail, Settings, Target, Timer, Truck } from "lucide-react";
import ModuloShell, { type ItemModulo } from "@/components/ModuloShell";
import { RUTA_ENTREGAS } from "@/lib/entregas/types";
import { RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

const items: ItemModulo[] = [
  { href: RUTA, label: "Resumen", icon: <LayoutDashboard size={17} aria-hidden="true" /> },
  { href: `${RUTA}/visor`, label: "Visor de órdenes", icon: <ListChecks size={17} aria-hidden="true" /> },
  { href: `${RUTA}/cumplimiento`, label: "Cumplimiento", icon: <Target size={17} aria-hidden="true" /> },
  { href: `${RUTA}/proveedores`, label: "Proveedores y correos", icon: <Mail size={17} aria-hidden="true" /> },
  { href: `${RUTA}/ediciones`, label: "Historial de ediciones", icon: <History size={17} aria-hidden="true" /> },
  { href: RUTA_ENTREGAS, label: "Entregas de proveedores", icon: <Truck size={17} aria-hidden="true" />, permiso: "entregas.consultar" },
  { href: `${RUTA_ENTREGAS}/calendario`, label: "Calendario de entregas", icon: <CalendarRange size={17} aria-hidden="true" />, permiso: "entregas.consultar" },
  { href: `${RUTA_ENTREGAS}/tiempos`, label: "Tiempos de proveedores", icon: <Timer size={17} aria-hidden="true" />, permiso: "entregas.consultar" },
  { href: `${RUTA_ENTREGAS}/configuracion`, label: "Configuración de entregas", icon: <Settings size={17} aria-hidden="true" />, permiso: "entregas.configurar" },
];

export default function VabMpLayout({ children }: { children: ReactNode }) {
  return <ModuloShell permiso="vab-mp.consultar" grupo="VAB MP" items={items} titulo={TITULO_MODULO}>{children}</ModuloShell>;
}
