import type { ReactNode } from "react";
import { SinAcceso } from "@/components/ModuloShell";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";

// El seguimiento de entregas exige, además de ver el VAB MP, consultar o configurar entregas.
export default async function EntregasLayout({ children }: { children: ReactNode }) {
  const acceso = await obtenerAcceso();
  if (!puede(acceso, "entregas.consultar") && !puede(acceso, "entregas.configurar")) {
    return <SinAcceso texto="No tienes permiso para ver el seguimiento de entregas. Si lo necesitas, pídeselo al administrador de la plataforma." />;
  }
  return children;
}
