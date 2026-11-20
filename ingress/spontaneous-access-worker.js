const encoder = new TextEncoder();

function networkAddress(value) {
  if (/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(value)) {
    const parts = value.split(".").map(Number);
    return parts.every((part) => part <= 255) ? parts.join(".") : null;
  }

  if (!value.includes(":") || !/^[0-9a-f:.]+$/i.test(value)) return null;
  const host = new URL("http://[" + value + "]/").hostname.slice(1, -1);
  const [head, tail] = host.split("::");
  const parts = head ? head.split(":") : [];
  if (tail !== undefined) {
    const last = tail ? tail.split(":") : [];
    parts.push(...Array(8 - parts.length - last.length).fill("0"), ...last);
  }
  if (parts.slice(0, 5).every((part) => part === "0") && parts[5] === "ffff") {
    const bytes = parts.slice(6).map((part) => parseInt(part, 16));
    return [bytes[0] >> 8, bytes[0] & 255, bytes[1] >> 8, bytes[1] & 255].join(".");
  }
  return parts.slice(0, 4).join(":") + "::/64";
}

async function sign(key, value) {
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Cache-Control": "no-store",
};

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/spontaneous-access") {
      return new Response(null, { status: 404, headers });
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return new Response(null, { status: 405, headers });

    try {
      // Cloudflare sets this header at the trusted ingress. Never honor X-Forwarded-For.
      const network = networkAddress(request.headers.get("CF-Connecting-IP") ?? "");
      if (!network || !env.SPONTANEOUS_INGRESS_KEY || env.SPONTANEOUS_INGRESS_KEY.length < 32) {
        return new Response(null, { status: 503, headers });
      }
      const target = new URL("/functions/v1/spontaneous-access", env.SUPABASE_URL);
      if (target.protocol !== "https:") return new Response(null, { status: 503, headers });
      const key = await crypto.subtle.importKey("raw", encoder.encode(env.SPONTANEOUS_INGRESS_KEY),
        { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const fingerprint = await sign(key, "visitor-v1:" + network);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = await sign(key, "ingress-v1:" + timestamp + ":" + fingerprint);
      return await fetch(target, {
        method: "POST",
        headers: {
          "Content-Type": request.headers.get("Content-Type") ?? "",
          "X-Spontaneous-Visitor": fingerprint,
          "X-Spontaneous-Timestamp": timestamp,
          "X-Spontaneous-Signature": signature,
        },
        body: request.body,
        redirect: "error",
      });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  },
};
