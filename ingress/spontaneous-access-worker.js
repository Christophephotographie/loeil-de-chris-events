const encoder = new TextEncoder();

function networkAddress(value) {
  if (/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(value)) {
    const parts = value.split(".").map(Number);
    return parts.every((part) => part <= 255) ? parts.join(".") : null;
  }

  if (!value.includes(":") || !/^[0-9a-f:.]+$/i.test(value)) return null;
  let host;
  try {
    host = new URL("http://[" + value + "]/").hostname.slice(1, -1);
  } catch {
    return null;
  }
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

function unavailable(stage) {
  return new Response(null, { status: 503, headers: { ...headers, "X-V10-Diagnostic": stage } });
}

async function settings(env) {
  if (!env.SPONTANEOUS_INGRESS_KEY || env.SPONTANEOUS_INGRESS_KEY.length < 32) throw Error();
  const target = new URL("/functions/v1/spontaneous-access", env.SUPABASE_URL);
  if (target.protocol !== "https:") throw Error();
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.SPONTANEOUS_INGRESS_KEY),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return { target, key };
}

export default {
  async scheduled(_event, env) {
    const { target, key } = await settings(env);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(key, "purge-v1:" + timestamp);
    const response = await fetch(target.href, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Spontaneous-Timestamp": timestamp,
        "X-Spontaneous-Signature": signature,
      },
      body: JSON.stringify({ action: "purge" }),
      redirect: "error",
    });
    if (!response.ok) throw Error("Purge of visitor fingerprints failed");
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" || url.host !== env.GATEWAY_HOST ||
        url.pathname !== "/spontaneous-access") {
      return new Response(null, { status: 404, headers });
    }
    if (request.headers.has("CF-Worker")) return new Response(null, { status: 403, headers });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return new Response(null, { status: 405, headers });

    // Cloudflare sets this header at the trusted ingress. Never honor X-Forwarded-For.
    const network = networkAddress(request.headers.get("CF-Connecting-IP") ?? "");
    if (!network) return unavailable("network");
    let target, key, fingerprint, timestamp, signature;
    try {
      ({ target, key } = await settings(env));
      fingerprint = await sign(key, "visitor-v1:" + network);
      timestamp = String(Math.floor(Date.now() / 1000));
      signature = await sign(key, "ingress-v1:" + timestamp + ":" + fingerprint);
    } catch {
      return unavailable("configuration");
    }
    // Supabase accepts at most 128 bytes. Forward a fixed-length body so
    // the upstream request does not depend on the incoming request stream.
    const reader = request.body?.getReader();
    const buffer = new Uint8Array(128);
    let length = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (length + value.length > buffer.length) {
            void reader.cancel().catch(() => {});
            return new Response(null, { status: 413, headers });
          }
          buffer.set(value, length);
          length += value.length;
        }
      } catch {
        return new Response(null, { status: 400, headers });
      }
    }
    try {
      return await fetch(target.href, {
        method: "POST",
        headers: {
          "Content-Type": request.headers.get("Content-Type") ?? "",
          "X-Spontaneous-Visitor": fingerprint,
          "X-Spontaneous-Timestamp": timestamp,
          "X-Spontaneous-Signature": signature,
        },
        body: buffer.subarray(0, length),
        redirect: "error",
      });
    } catch {
      return unavailable("upstream");
    }
  },
};
