import "server-only";

// Microsoft Graph v1.0 con OAuth 2.0 Client Credentials (permisos de aplicación Mail.Send y Calendars.ReadWrite
// en la app de Entra de Logística). El secreto solo vive en el servidor; los errores se registran sin credenciales.

const GRAPH = "https://graph.microsoft.com/v1.0";
const INTENTOS = 3;

type TokenCache = { valor: string; vence: number };
let tokenCache: TokenCache | null = null;

export class ErrorGraph extends Error {
  constructor(message: string, readonly status: number, readonly codigo?: string) {
    super(message);
  }
}

function credenciales() {
  const tenant = process.env.ENTRA_TENANT_ID?.trim();
  const cliente = (process.env.GRAPH_CLIENT_ID || process.env.ENTRA_CLIENT_ID)?.trim();
  const secreto = process.env.GRAPH_CLIENT_SECRET?.trim();
  if (!tenant || !cliente || !secreto) throw new ErrorGraph("Faltan ENTRA_TENANT_ID, GRAPH_CLIENT_ID o GRAPH_CLIENT_SECRET en el servidor.", 0, "configuracion");
  return { tenant, cliente, secreto };
}

export function graphConfigurado() {
  try { credenciales(); return true; } catch { return false; }
}

async function token(): Promise<string> {
  if (tokenCache && tokenCache.vence > Date.now() + 60_000) return tokenCache.valor;
  const { tenant, cliente, secreto } = credenciales();
  const cuerpo = new URLSearchParams({ client_id: cliente, client_secret: secreto, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" });
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, { method: "POST", body: cuerpo, signal: AbortSignal.timeout(20000) });
  const datos = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !datos.access_token) throw new ErrorGraph(`No se obtuvo el token de Microsoft (${r.status} ${datos.error ?? ""}).`, r.status, datos.error);
  tokenCache = { valor: datos.access_token, vence: Date.now() + (datos.expires_in ?? 3600) * 1000 };
  return tokenCache.valor;
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Petición a Graph con reintentos controlados en 429/503/504, respetando Retry-After. */
async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<{ status: number; datos: T | null }> {
  let ultimo: ErrorGraph | null = null;
  for (let intento = 1; intento <= INTENTOS; intento++) {
    const r = await fetch(`${GRAPH}${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", Prefer: 'outlook.timezone="SA Pacific Standard Time"' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(30000),
    });
    if (r.ok) {
      const texto = await r.text();
      return { status: r.status, datos: texto ? (JSON.parse(texto) as T) : null };
    }
    const error = (await r.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    ultimo = new ErrorGraph(`Graph respondió ${r.status}: ${error?.error?.code ?? ""} ${error?.error?.message ?? ""}`.trim(), r.status, error?.error?.code);
    if (r.status === 401) tokenCache = null;
    if (![401, 429, 503, 504].includes(r.status) || intento === INTENTOS) break;
    const retryAfter = Number(r.headers.get("Retry-After"));
    await esperar(Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * intento, 30000));
  }
  throw ultimo ?? new ErrorGraph("Graph no respondió.", 0);
}

export type Correo = { de: string; para: string[]; asunto: string; html: string; responderA?: string[] };

/** POST /users/{de}/sendMail. Graph no devuelve id del mensaje (202 Accepted). */
export async function enviarCorreo(c: Correo): Promise<void> {
  await pedir("POST", `/users/${encodeURIComponent(c.de)}/sendMail`, {
    message: {
      subject: c.asunto,
      body: { contentType: "HTML", content: c.html },
      toRecipients: c.para.map((address) => ({ emailAddress: { address } })),
      replyTo: c.responderA?.map((address) => ({ emailAddress: { address } })),
    },
    saveToSentItems: true,
  });
}

export type Evento = {
  organizador: string;
  asistentes: string[];
  asunto: string;
  html: string;
  /** Día completo (fecha) o con hora (fecha + hora «HH:MM» y duración). */
  fecha: string;
  hora?: string | null;
  duracionMin: number;
  teams: boolean;
  /** Para idempotencia: Graph descarta un segundo evento con el mismo transactionId. */
  idTransaccion: string;
};

function finDe(fecha: string, hora: string, minutos: number) {
  const inicio = new Date(`${fecha}T${hora}:00Z`);
  inicio.setUTCMinutes(inicio.getUTCMinutes() + minutos);
  return inicio.toISOString().slice(0, 19);
}

function cuerpoEvento(e: Evento) {
  const zona = "SA Pacific Standard Time"; // Bogotá
  const conHora = Boolean(e.hora);
  const siguiente = new Date(`${e.fecha}T00:00:00Z`);
  siguiente.setUTCDate(siguiente.getUTCDate() + 1);
  return {
    subject: e.asunto,
    body: { contentType: "HTML", content: e.html },
    start: { dateTime: conHora ? `${e.fecha}T${e.hora}:00` : `${e.fecha}T00:00:00`, timeZone: zona },
    end: { dateTime: conHora ? finDe(e.fecha, e.hora!, e.duracionMin) : `${siguiente.toISOString().slice(0, 10)}T00:00:00`, timeZone: zona },
    isAllDay: !conHora,
    showAs: conHora ? "busy" : "free",
    isReminderOn: true,
    reminderMinutesBeforeStart: conHora ? 60 : 1080,
    attendees: e.asistentes.map((address) => ({ emailAddress: { address }, type: "required" })),
    ...(e.teams ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
  };
}

/** POST /users/{organizador}/events. Devuelve id y enlace web del evento. */
export async function crearEvento(e: Evento): Promise<{ id: string; link: string | null }> {
  const { datos } = await pedir<{ id: string; webLink?: string }>("POST", `/users/${encodeURIComponent(e.organizador)}/events`, {
    ...cuerpoEvento(e),
    transactionId: e.idTransaccion,
  });
  if (!datos?.id) throw new ErrorGraph("Graph no devolvió el id del evento.", 0);
  return { id: datos.id, link: datos.webLink ?? null };
}

/** PATCH del evento existente (reprogramación aprobada): no se crea otro. */
export async function actualizarEvento(id: string, e: Evento): Promise<{ id: string; link: string | null }> {
  const { datos } = await pedir<{ id: string; webLink?: string }>("PATCH", `/users/${encodeURIComponent(e.organizador)}/events/${encodeURIComponent(id)}`, cuerpoEvento(e));
  return { id: datos?.id ?? id, link: datos?.webLink ?? null };
}
