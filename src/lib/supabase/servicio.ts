import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SCHEMA } from "@/lib/supabase/server";

// Cliente con la clave de servicio: OMITE el RLS. Solo para procesos sin sesión de usuario
// (motor programado de entregas y página pública del proveedor), siempre después de validar
// la clave del cron o el token del proveedor. Nunca se importa desde un componente de cliente.
export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno del servidor.");
  return createClient(url, clave, { db: { schema: SCHEMA }, auth: { persistSession: false, autoRefreshToken: false } });
}

/** Cliente del schema logistica (de servicio o con la sesión del usuario). */
export type Db = ReturnType<typeof createServiceClient>;
