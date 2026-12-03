import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ejecutarMotor } from "@/lib/entregas/motor";

// Disparador del motor de entregas. Lo llama pg_cron (Supabase) con «Authorization: Bearer <ENTREGAS_CRON_SECRET>».
// No usa sesión de usuario (el proxy lo deja pasar); sin la clave correcta responde 401.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function autorizado(request: NextRequest) {
  const esperado = process.env.ENTREGAS_CRON_SECRET?.trim();
  const recibido = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!esperado || esperado.length < 32) return false;
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!autorizado(request)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  const resultado = await ejecutarMotor("cron");
  return NextResponse.json(resultado, { status: resultado.estado === "error" ? 500 : 200 });
}
