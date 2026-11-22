import { createClient } from "npm:@supabase/supabase-js@2.89.0";

export const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
export const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
export const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}
export function denied(data: { expired?: boolean; blocked?: boolean; suspended?: boolean } | null) {
  if (data?.suspended) return json({ valid:false, error:"Diffusion temporairement suspendue" }, 423);
  if (data?.expired) return json({ valid:false, expired:true, error:"La période d’accès à cette galerie est terminée." }, 410);
  if (data?.blocked) return json({ valid:false, error:"Trop de tentatives. Réessayez dans quelques minutes." }, 429);
  return json({ valid:false, error:"Code ou session indisponible. Vérifiez le code de l’événement." }, 403);
}

export function serve(handler: (body: Record<string, unknown>) => Promise<Response>) {
  Deno.serve(async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { status:204, headers });
    if (request.method !== "POST") return json({ error:"Méthode non autorisée" }, 405);
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      return json({ error:"Format invalide" }, 415);
    }
    let body;
    try {
      const reader = request.body?.getReader();
      const buffer = new Uint8Array(512);
      let length = 0;
      while (reader) {
        const { value, done } = await reader.read();
        if (done) break;
        if (length + value.length > buffer.length) {
          void reader.cancel();
          return json({ error:"Requête trop longue" }, 413);
        }
        buffer.set(value, length);
        length += value.length;
      }
      body = JSON.parse(new TextDecoder().decode(buffer.subarray(0,length)));
      if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
    } catch {
      return json({ error:"Requête invalide" }, 400);
    }
    try {
      return await handler(body);
    } catch {
      return json({ error:"Galerie temporairement indisponible." }, 503);
    }
  });
}
