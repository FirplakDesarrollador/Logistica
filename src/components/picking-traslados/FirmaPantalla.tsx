"use client";

import { useEffect, useRef, useState } from "react";
import SignaturePad from "signature_pad";
import { Check, Eraser, PenLine, Trash2, X } from "lucide-react";

// Firma en pantalla, mismo proceso que la app de TI (Desktop/TI, SignaturePad.tsx): ventana a pantalla completa
// con Cancelar / Limpiar / Guardar, y la firma se reduce a ~600 px en PNG para que pese poco.
// El PNG se cifra en el servidor (AES-256-GCM); en el navegador solo vive mientras se diligencia la entrega.

const ANCHO_MAXIMO = 600;

function reducir(origen: HTMLCanvasElement) {
  const escala = Math.min(1, ANCHO_MAXIMO / origen.width);
  const salida = document.createElement("canvas");
  salida.width = Math.round(origen.width * escala);
  salida.height = Math.round(origen.height * escala);
  const ctx = salida.getContext("2d");
  if (!ctx) return origen.toDataURL("image/png");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, salida.width, salida.height);
  ctx.drawImage(origen, 0, 0, salida.width, salida.height);
  return salida.toDataURL("image/png");
}

export default function FirmaPantalla({ firma, onCambio, nombre }: { firma: string; onCambio: (dataUrl: string) => void; nombre: string | null }) {
  const [abierta, setAbierta] = useState(false);
  const [vacia, setVacia] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePad | null>(null);

  useEffect(() => {
    if (!abierta || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const pad = new SignaturePad(canvas, { backgroundColor: "rgb(255, 255, 255)", penColor: "rgb(20, 33, 43)", minWidth: 1, maxWidth: 3 });
    padRef.current = pad;
    pad.addEventListener("endStroke", () => setVacia(pad.isEmpty()));
    const ajustar = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const padre = canvas.parentElement;
      if (!padre) return;
      canvas.width = padre.offsetWidth * ratio;
      canvas.height = padre.offsetHeight * ratio;
      canvas.getContext("2d")?.scale(ratio, ratio);
      pad.clear();
      setVacia(true);
    };
    const t = window.setTimeout(ajustar, 10);
    window.addEventListener("resize", ajustar);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierta(false); };
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", ajustar);
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
      pad.off();
      padRef.current = null;
    };
  }, [abierta]);

  const guardar = () => {
    if (!padRef.current || padRef.current.isEmpty() || !canvasRef.current) return;
    onCambio(reducir(canvasRef.current));
    setAbierta(false);
  };

  return (
    <div className="pk-firma">
      {!firma ? (
        <button type="button" className="pk-firma-vacia" onClick={() => setAbierta(true)}>
          <PenLine size={24} aria-hidden="true" />
          <span>Toca aquí para que {nombre ?? "quien recibe"} firme</span>
        </button>
      ) : (
        <div className="pk-firma-lista">
          <div className="pk-firma-encabezado">
            <span className="pk-firma-ok"><Check size={14} aria-hidden="true" /> Firma capturada</span>
            <button type="button" className="pk-icono" onClick={() => onCambio("")} aria-label="Borrar la firma"><Trash2 size={18} aria-hidden="true" /></button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL local, no pasa por el optimizador */}
          <img src={firma} alt={`Firma de ${nombre ?? "quien recibe"}`} />
          <button type="button" className="billing-secondary-button" onClick={() => setAbierta(true)}>Firmar de nuevo</button>
        </div>
      )}

      {abierta && (
        <div className="pk-firma-modal" role="dialog" aria-modal="true" aria-labelledby="pk-firma-titulo">
          <div className="pk-firma-caja">
            <header>
              <div>
                <h3 id="pk-firma-titulo">Firma de {nombre ?? "quien recibe"}</h3>
                <p>Firma con el dedo o con el mouse dentro del recuadro.</p>
              </div>
              <button type="button" className="pk-icono" onClick={() => setAbierta(false)} aria-label="Cerrar sin guardar"><X size={22} aria-hidden="true" /></button>
            </header>
            <div className="pk-firma-lienzo">
              <canvas ref={canvasRef} aria-label="Recuadro para firmar" />
            </div>
            <footer>
              <button type="button" className="billing-secondary-button" onClick={() => setAbierta(false)}><X size={18} aria-hidden="true" /> Cancelar</button>
              <button type="button" className="billing-secondary-button" onClick={() => { padRef.current?.clear(); setVacia(true); }}><Eraser size={18} aria-hidden="true" /> Limpiar</button>
              <button type="button" className="billing-primary-button" onClick={guardar} disabled={vacia}><Check size={18} aria-hidden="true" /> Guardar firma</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
