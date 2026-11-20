import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Cache-Control": "no-store",
};

function json(body: unknown, status: number, retryAfter?: number) {
  const responseHeaders = new Headers(headers);
  if (retryAfter) responseHeaders.set("Retry-After", String(retryAfter));
  return Response.json(body, { status, headers: responseHeaders });
}

async function readPayload(request: Request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(128);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      void reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  let body;
  try {
    body = await readPayload(request);
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Requête invalide" }, 400);
  }

  try {
    if (body.action === "photographer" && Object.keys(body).length === 1) {
      const token = /^Bearer (\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
      if (!token) return json({ error: "Connexion requise" }, 401);
      const { data, error } = await db.auth.getUser(token);
      if (error || !data.user) return json({ error: "Connexion requise" }, 401);
      if (data.user.app_metadata.spontaneous_photographer !== true) {
        return json({ error: "Accès photographe requis" }, 403);
      }
      const result = await db.rpc("spontaneous_daily_access", { candidate: null });
      if (result.error || !result.data) return json({ error: "Service indisponible" }, 503);
      return json({ pin: result.data.pin, valid_for_ms: result.data.valid_for_ms }, 200);
    }

    if (body.action !== "verify" || Object.keys(body).length !== 2 ||
        typeof body.pin !== "string" || !/^[0-9]{4}$/.test(body.pin)) {
      return json({ error: "Saisissez exactement quatre chiffres" }, 400);
    }

    const { data, error } = await db.rpc("spontaneous_daily_access", { candidate: body.pin });
    if (error || !data) return json({ error: "Service indisponible" }, 503);
    if (data.status === "valid") return json({ valid_for_ms: data.valid_for_ms }, 200);
    if (data.status === "blocked") return json({ retry_after: data.retry_after }, 429, data.retry_after);
    return json({ error: "Code incorrect" }, 403);
  } catch {
    return json({ error: "Service indisponible" }, 503);
  }
});
