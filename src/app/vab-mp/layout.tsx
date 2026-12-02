import type { ReactNode } from "react";
import { History, House, LayoutDashboard, ListChecks, Mail, Target } from "lucide-react";
import AppShell, { type NavGroup } from "@/components/AppShell";
import { getSessionUser } from "@/lib/auth/session";
import { RUTA, TITULO_MODULO } from "@/lib/vab-mp/types";

const navegacion: NavGroup[] = [
  { label: "Logística", items: [{ href: "/", label: "Inicio", icon: <House size={17} aria-hidden="true" /> }] },
  {
    label: "VAB MP",
    items: [
      { href: RUTA, label: "Resumen", icon: <LayoutDashboard size={17} aria-hidden="true" /> },
      { href: `${RUTA}/visor`, label: "Visor de órdenes", icon: <ListChecks size={17} aria-hidden="true" /> },
      { href: `${RUTA}/cumplimiento`, label: "Cumplimiento", icon: <Target size={17} aria-hidden="true" /> },
      { href: `${RUTA}/proveedores`, label: "Proveedores y correos", icon: <Mail size={17} aria-hidden="true" /> },
      { href: `${RUTA}/ediciones`, label: "Historial de ediciones", icon: <History size={17} aria-hidden="true" /> },
    ],
  },
];

export default async function VabMpLayout({ children }: { children: ReactNode }) {
  const usuario = await getSessionUser();
  return (
    <AppShell navigation={navegacion} title={TITULO_MODULO} user={{ name: usuario?.name ?? "Usuario Firplak", email: usuario?.email ?? "" }}>
      <div className="modulo-pagina">{children}</div>
    </AppShell>
  );
}
