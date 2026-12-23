// Server-side proxy to the api container. The api is cluster-internal only, so
// the web app forwards selected paths to API_URL, read at REQUEST time (not baked
// by next.config rewrites at build). Used by the /api/* catch-all and the root
// MCP paths (/mcp transport + /.well-known/oauth-* discovery) that sit at the api
// root, outside /api/*, and so are not covered by the catch-all.

const API_URL = process.env.API_URL ?? "http://localhost:3601";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export async function forwardToApi(request: Request): Promise<Response> {
  const incoming = new URL(request.url);
  const target = `${API_URL}${incoming.pathname}${incoming.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) headers.set(key, value);
  });
  // Preserve the tenant-bearing host across the hop so apps/api's resolver sees
  // the customer-facing hostname instead of the internal one.
  const originalHost = request.headers.get("host");
  if (originalHost && !headers.has("x-forwarded-host")) {
    headers.set("x-forwarded-host", originalHost);
  }

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (hasBody) {
    init.body = request.body;
    init.duplex = "half";
  }

  try {
    return await fetch(target, init);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(`upstream fetch failed: ${message}`, { status: 502 });
  }
}
