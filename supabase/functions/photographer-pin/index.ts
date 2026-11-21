import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const url = Deno.env.get("SUPABASE_URL")!;
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, options);
const encoder = new TextEncoder();
const signingKey = crypto.subtle.importKey("raw", encoder.encode(serviceKey), {
  name: "HMAC", hash: "SHA-256",
}, false, ["sign"]);
async function internalPassword(ownerId: string) {
  const digest = await crypto.subtle.sign("HMAC", await signingKey, encoder.encode("v10-photographer-auth:" + ownerId));
  return "V10!a" + Array.from(new Uint8Array(digest).slice(0, 24), byte => byte.toString(16).padStart(2, "0")).join("");
}
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Cache-Control": "no-store",
};
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}
function sessionId(token: string): string {
  const segment = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const id = JSON.parse(atob(segment)).session_id;
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) throw Error("Session invalide");
  return id;
}
async function manage(action: string, token: string, owner: string) {
  const { data, error } = await admin.rpc("v10_manage_photographer_session", {
    action, session_id: sessionId(token), owner_id: owner,
  });
  if (error || data !== true) throw Error("Session indisponible");
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "Requête invalide." }, 400);
  const buffer = new Uint8Array(4096);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) {
      void reader.cancel();
      return json({ error: "Requête trop longue." }, 413);
    }
    buffer.set(value, length);
    length += value.length;
  }
  let body;
  try { body = JSON.parse(new TextDecoder().decode(buffer.subarray(0, length))); }
  catch { return json({ error: "Requête invalide." }, 400); }
  try {
    if (body?.action === "logout" && typeof body.token === "string") {
      const { data } = await admin.auth.getUser(body.token);
      if (!data.user) return json({ error: "Session indisponible." }, 401);
      await manage("close", body.token, data.user.id);
      await admin.auth.admin.signOut(body.token, "local");
      return new Response(null, { status: 204, headers });
    }
    if (body?.action !== "login" || typeof body.pin !== "string" || !/^[0-9]{6}$/.test(body.pin)) {
      return json({ error: "Saisissez exactement six chiffres." }, 400);
    }
    const { data, error } = await admin.rpc("v10_check_photographer_pin", { candidate: body.pin });
    if (error || data?.status === "unconfigured") return json({ error: "Accès photographe indisponible." }, 503);
    if (data?.status === "blocked") return json({ error: "Trop de tentatives.", retry_after: data.retry_after }, 429);
    if (data?.status !== "valid") return json({ error: "Code incorrect." }, 403);

    const { data: account } = await admin.auth.admin.getUserById(data.photographer_id);
    const owner = account.user;
    if (!owner?.email_confirmed_at || !owner.email || owner.app_metadata.spontaneous_photographer !== true) {
      return json({ error: "Accès photographe indisponible." }, 503);
    }
    // Only the verified personal PIN reaches this server-to-server exchange.
    const password = await internalPassword(owner.id);
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(password));
    const version = Array.from(new Uint8Array(digest).slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("");
    if (owner.app_metadata.v10_password_version !== version) {
      const { error: setupError } = await admin.auth.admin.updateUserById(owner.id, {
        password, app_metadata: { ...owner.app_metadata, v10_password_version: version },
      });
      if (setupError) throw Error("Connexion indisponible");
    }
    const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, options);
    const { data: login, error: loginError } = await auth.auth.signInWithPassword({ email: owner.email, password });
    if (loginError || login.user?.id !== owner.id || !login.session) throw Error("Connexion indisponible");
    await manage("open", login.session.access_token, owner.id);
    return json({ token: login.session.access_token, user_id: owner.id, expires_in: 900 });
  } catch {
    return json({ error: "Connexion indisponible." }, 503);
  }
});
