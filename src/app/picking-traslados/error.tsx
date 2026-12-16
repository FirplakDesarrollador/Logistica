"use client";

import Link from "next/link";
import { CircleAlert, RotateCcw } from "lucide-react";

// Error del módulo (manual 7.8 y 9): qué pasó, qué hacer y «Reintentar». Lo más común: SAP tarda o no responde.
export default function ErrorPicking({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="modulo-error">
      <div className="billing-alert" role="alert">
        <CircleAlert size={18} aria-hidden="true" />
        <span>No pudimos cargar la información de SAP. A veces SAP tarda en responder la primera consulta: intenta de nuevo en unos segundos. Si el problema sigue, avisa al administrador de la plataforma.</span>
        <button type="button" onClick={reset}><RotateCcw size={15} aria-hidden="true" /> Reintentar</button>
      </div>
      <Link className="billing-secondary-button" href="/">Volver al inicio</Link>
    </div>
  );
}
