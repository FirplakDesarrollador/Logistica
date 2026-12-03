import type { Metadata } from "next";
import Image from "next/image";
import { CalendarDays, CircleAlert, Info, PackageCheck } from "lucide-react";
import RespuestaProveedor from "@/components/entregas/RespuestaProveedor";
import { hoyColombia } from "@/lib/consulta";
import { leerLineas, normalizarSolicitud } from "@/lib/entregas/datos";
import { hashToken, tokenValido } from "@/lib/entregas/token";
import { COLUMNAS_SOLICITUD, ESTADOS_RESPONDIBLES, type LineaSolicitud, type Solicitud } from "@/lib/entregas/types";
import { formatDateLong, formatNumber } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/servicio";

// Página pública del proveedor (sin sesión; la protege el token del enlace, del que solo se guarda el hash).
// Abrir el enlace no registra nada: la respuesta solo se guarda al enviar el formulario.

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Confirmación de entrega | Firplak",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const expiraTexto = (valor: string) =>
  new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeStyle: "short", timeZone: "America/Bogota" }).format(new Date(valor));

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <div className="entregas-publico">
      <header className="entregas-publico-cabecera">
        <Image src="/brand/firplak-wordmark-negativo.png" alt="Firplak" width={140} height={32} priority />
      </header>
      <main className="entregas-publico-cuerpo">{children}</main>
      <footer className="entregas-publico-pie">FIRPLAK S.A. · Almacén de Materia Prima y Compras</footer>
    </div>
  );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <Marco>
      <section className="entregas-publico-tarjeta">
        <div className="form-aviso info" role="status"><Info size={20} aria-hidden="true" /><span><strong>{titulo}</strong><br />{texto}</span></div>
      </section>
    </Marco>
  );
}

const SIN_ENLACE = { titulo: "Enlace no válido", texto: "El enlace no es válido o fue reemplazado por uno más reciente. Use el botón del último correo que recibió de FIRPLAK." };

export default async function ConfirmarEntregaPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ respuesta?: string }> }) {
  const [{ token }, { respuesta }] = await Promise.all([params, searchParams]);
  if (!tokenValido(token)) return <Aviso {...SIN_ENLACE} />;

  const db = createServiceClient();
  const { data, error } = await db.from("entregas_solicitudes").select(COLUMNAS_SOLICITUD).eq("token_hash", hashToken(token)).maybeSingle();
  if (error) {
    console.error("No se pudo leer la solicitud del proveedor", error.code, error.message);
    return <Aviso titulo="No pudimos cargar la solicitud" texto="Intente de nuevo en unos minutos. Si el problema continúa, comuníquese con el área de Compras de FIRPLAK." />;
  }
  if (!data) return <Aviso {...SIN_ENLACE} />;

  const s = normalizarSolicitud(data as Solicitud);
  const lineas: LineaSolicitud[] = ((await leerLineas(db, [s.id])).get(s.id) ?? []).filter((l) => l.estado_linea === "pendiente" || l.estado_linea === "parcial");

  if (s.respuesta) {
    const texto = s.respuesta === "confirma"
      ? `Usted confirmó la entrega para el ${formatDateLong(s.fecha_confirmada ?? s.fecha_entrega)}${s.hora_estimada ? ` a las ${s.hora_estimada}` : ""}.`
      : `Usted propuso como nueva fecha el ${s.nueva_fecha_propuesta ? formatDateLong(s.nueva_fecha_propuesta) : "—"}. El área de Compras la está revisando.`;
    return <Aviso titulo="Su respuesta ya fue registrada" texto={`${texto} Si necesita cambiarla, comuníquese con el área de Compras de FIRPLAK.`} />;
  }
  if (!ESTADOS_RESPONDIBLES.includes(s.estado) || lineas.length === 0) {
    return <Aviso titulo="Esta solicitud ya no requiere respuesta" texto="La orden de compra cambió o ya fue recibida. Si tiene dudas, comuníquese con el área de Compras de FIRPLAK." />;
  }
  if (!s.token_expira || new Date(s.token_expira) < new Date()) {
    return <Aviso titulo="El enlace venció" texto="Comuníquese con el área de Compras de FIRPLAK para confirmar o reprogramar la entrega." />;
  }

  const ocs = [...new Set(lineas.map((l) => l.numero_oc))];
  const inicial = respuesta === "si" ? "confirma" : respuesta === "no" ? "reprograma" : null;

  return (
    <Marco>
      <section className="entregas-publico-tarjeta">
        <p className="entregas-publico-kicker"><PackageCheck size={15} aria-hidden="true" /> SOLICITUD DE CONFIRMACIÓN DE ENTREGA</p>
        <h1>{s.nombre_proveedor}</h1>
        <dl className="entregas-publico-datos">
          <div><dt>{ocs.length > 1 ? "Órdenes de compra" : "Orden de compra"}</dt><dd>{ocs.join(", ")}</dd></div>
          <div><dt>Fecha programada de entrega</dt><dd><CalendarDays size={16} aria-hidden="true" /> {formatDateLong(s.fecha_entrega)}{s.fecha_estimada ? " (estimada)" : ""}</dd></div>
          <div><dt>Enlace válido hasta</dt><dd>{expiraTexto(s.token_expira)}</dd></div>
        </dl>

        <div className="entregas-publico-tabla">
          <table className="billing-data-table vab-tabla">
            <caption className="sr-only">Referencias pendientes por entregar</caption>
            <thead>
              <tr><th>OC</th><th>Emisión</th><th>Artículo</th><th>Descripción</th><th className="num">Solicitada</th><th className="num">Recibida</th><th className="num">Pendiente</th><th>Unidad</th></tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={`${l.doc_entry}-${l.line_num}`}>
                  <td>{l.numero_oc}</td>
                  <td>{l.fecha_oc ? formatDateLong(l.fecha_oc) : "—"}</td>
                  <td>{l.codigo_articulo}</td>
                  <td>{l.descripcion ?? "—"}</td>
                  <td className="num">{formatNumber(l.cantidad)}</td>
                  <td className="num">{formatNumber(l.recibido)}</td>
                  <td className="num"><strong>{formatNumber(l.pendiente)}</strong></td>
                  <td>{l.unidad ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="entregas-publico-nota"><CircleAlert size={15} aria-hidden="true" /> Su respuesta solo se registra al pulsar el botón de confirmar.</p>
        <RespuestaProveedor token={token} inicial={inicial} hoy={hoyColombia()} />
      </section>
    </Marco>
  );
}
