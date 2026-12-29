import type { ReactNode } from "react";
import { ClipboardList, FlaskConical, History, MapPinned, PackageSearch } from "lucide-react";
import ModuloShell, { type ItemModulo } from "@/components/ModuloShell";
import { companiaSap } from "@/lib/sap/service-layer.ts";
import { RUTA_PICKING, TITULO_PICKING } from "@/lib/picking-traslados/types";

const COMPANIA_PRODUCCION = "Firplak_SA";

const items: ItemModulo[] = [
  { href: RUTA_PICKING, label: "Solicitudes de traslado", icon: <PackageSearch size={17} aria-hidden="true" /> },
  { href: `${RUTA_PICKING}/picking`, label: "Pickings", icon: <ClipboardList size={17} aria-hidden="true" /> },
  { href: `${RUTA_PICKING}/historial`, label: "Historial de traslados", icon: <History size={17} aria-hidden="true" /> },
  { href: `${RUTA_PICKING}/pasillos`, label: "Pasillos y almacenes", icon: <MapPinned size={17} aria-hidden="true" /> },
];

// Mientras el proceso se valida, el módulo trabaja contra la compañía de pruebas de SAP (PruebasFirplak).
// El aviso se muestra en todas las pantallas hasta que SAP_COMPANY_DB apunte a Firplak_SA.
export default function PickingLayout({ children }: { children: ReactNode }) {
  let compania = "";
  try {
    compania = companiaSap();
  } catch {
    compania = ""; // sin configuración de SAP: las páginas muestran el error
  }
  return (
    <ModuloShell permiso="picking-traslados.consultar" grupo={TITULO_PICKING} titulo={TITULO_PICKING} items={items}>
      {compania && compania !== COMPANIA_PRODUCCION && (
        <div className="pk-pruebas" role="note">
          <FlaskConical size={18} aria-hidden="true" />
          <span><strong>Entorno de pruebas de SAP ({compania}).</strong> Lo que se haga aquí no afecta a Firplak_SA.</span>
        </div>
      )}
      {children}
    </ModuloShell>
  );
}
