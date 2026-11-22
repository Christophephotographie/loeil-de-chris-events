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

const encoder = new TextEncoder();

async function verifyIngress(request: Request, scope: string, fingerprint = "") {
  const timestamp = request.headers.get("X-Spontaneous-Timestamp") ?? "";
  const signature = request.headers.get("X-Spontaneous-Signature") ?? "";
  const key = Deno.env.get("SPONTANEOUS_INGRESS_KEY");
  if (!key || key.length < 32 || !/^[0-9a-f]{64}$/.test(signature) ||
      !/^[0-9]{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 60) {
    return false;
  }
  const signingKey = await crypto.subtle.importKey("raw", encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g)!, (byte) => parseInt(byte, 16));
  const message = scope + ":" + timestamp + (fingerprint ? ":" + fingerprint : "");
  return crypto.subtle.verify("HMAC", signingKey, bytes, encoder.encode(message));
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
    if (body.action === "purge" && Object.keys(body).length === 1) {
      if (!await verifyIngress(request, "purge-v1")) return json({ error: "Accès refusé" }, 403);
      const { error } = await db.rpc("purge_spontaneous_visitor_limits");
      if (error) return json({ error: "Purge indisponible" }, 503);
      return new Response(null, { status: 204, headers });
    }

    if (body.action === "photographer" && Object.keys(body).length === 1) {
      const token = /^Bearer (\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
      if (!token) return json({ error: "Connexion requise" }, 401);
      const { data, error } = await db.auth.getUser(token);
      if (error || !data.user) return json({ error: "Connexion requise" }, 401);
      if (data.user.app_metadata.spontaneous_photographer !== true) {
        return json({ error: "Accès photographe requis" }, 403);
      }
      const segment = token.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/");
      const sessionId = segment && JSON.parse(atob(segment)).session_id;
      if (!sessionId || !data.user.id) return json({ error: "Connexion requise" }, 401);
      const active = await db.rpc("v10_manage_photographer_session", {
        action: "check", session_id: sessionId, owner_id: data.user.id,
      });
      if (active.error || active.data !== true) return json({ error: "Connexion requise" }, 401);
      const result = await db.rpc("spontaneous_daily_access", { candidate: null, visitor_key: null });
      if (result.error || !result.data) return json({ error: "Service indisponible" }, 503);
      return json({ pin: result.data.pin, valid_for_ms: result.data.valid_for_ms }, 200);
    }

    if (body.action !== "verify" || Object.keys(body).length !== 2 ||
        typeof body.pin !== "string" || !/^[A-Z0-9]{4}$/.test(body.pin)) {
      return json({ error: "Saisissez exactement quatre caractères" }, 400);
    }

    const visitor = request.headers.get("X-Spontaneous-Visitor") ?? "";
    if (!/^[0-9a-f]{64}$/.test(visitor) || !await verifyIngress(request, "ingress-v1", visitor)) {
      return json({ error: "Vérification du code indisponible" }, 503);
    }

    const { data, error } = await db.rpc("spontaneous_daily_access", {
      candidate: body.pin, visitor_key: visitor,
    });
    if (error || !data) return json({ error: "Service indisponible" }, 503);
    if (data.status === "suspended") return json({ error: "Diffusion temporairement suspendue" }, 423);
    if (data.status === "expired") return json({ error: "Le code du jour a expiré" }, 403);
    if (data.status === "valid") return json({ valid_for_ms: data.valid_for_ms }, 200);
    if (data.status === "blocked") return json({ retry_after: data.retry_after }, 429, data.retry_after);
    return json({ error: "Code incorrect" }, 403);
  } catch {
    return json({ error: "Service indisponible" }, 503);
  }
});
