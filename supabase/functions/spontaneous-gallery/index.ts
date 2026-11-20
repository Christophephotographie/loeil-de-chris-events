import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return json({ error: "Format incorrect" }, 415);
  }

  let body;
  try {
    // Read only a bounded payload. A selfie is never part of this API.
    const reader = request.body?.getReader();
    const bytes = new Uint8Array(512);
    let length = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        void reader.cancel();
        return json({ error: "Requête trop longue" }, 413);
      }
      bytes.set(value, length);
      length += value.length;
    }
    body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== "code" && key !== "id")) {
    return json({ error: "Requête invalide" }, 400);
  }
  const { code, id = null } = body;
  if (typeof code !== "string" || !uuid.test(code) ||
      (id !== null && (typeof id !== "string" || !uuid.test(id)))) {
    return json({ error: "Code ou photo invalide" }, 400);
  }

  const lookup = () => db.rpc("spontaneous_available", { gallery: code, photo: id });
  try {
    const { data, error } = await lookup();
    if (error) return json({ error: "Service indisponible" }, 503);
    if (id === null) {
      return json({ photos: data.map(({ id, expires_at }: { id: string; expires_at: string }) => ({ id, expires_at })) });
    }
    const row = data[0];
    if (!row) return json({ error: "Photo indisponible" }, 404);

    const { data: file, error: downloadError } = await db.storage
      .from("spontaneous-downloads").download(`${row.photographer_id}/${row.id}.jpg`);
    if (downloadError || !file) return json({ error: "Photo indisponible" }, 404);

    // Recheck publication and expiry after fetching the private object.
    const current = await lookup();
    if (current.error) return json({ error: "Service indisponible" }, 503);
    if (!current.data.length) return json({ error: "Photo indisponible" }, 404);
    return new Response(file, {
      headers: { ...headers, "Content-Type": "image/jpeg", "Content-Disposition": "attachment; filename=photo.jpg" },
    });
  } catch {
    return json({ error: "Service indisponible" }, 503);
  }
});
