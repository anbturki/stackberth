import { readVendoredScript, type ScriptBasename } from "@/lib/vendored-script";

// Public-route helper for /i/[id] and /j/[id]: load a vendored bootstrap
// script from apps/web/public/, prefix it with an STACKBERTH_* env preamble,
// and return text/x-shellscript. No user-controlled paths flow in here
// (closed set + no env override) so there is no path-traversal surface.

export type { ScriptBasename };

// cuid2 is lowercase base36 (length 24 by default). The 64-char upper
// bound is defensive against future configurable cuid2 sizes; the
// edge-anchored hyphen rule rejects "-foo" and "foo-".
export const HOST_CLUSTER_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

const LOG_PREFIX = "[personalized-script]";

export async function servePersonalizedScript(opts: {
  req: Request;
  id: string;
  basename: ScriptBasename;
}): Promise<Response> {
  const { req, id, basename } = opts;

  if (!HOST_CLUSTER_ID_PATTERN.test(id)) return badRequest("invalid id");

  const body = await readVendoredScript(basename);
  if (body === null) return unavailable(basename);
  if (!isValidScriptBody(body)) {
    console.error(`${LOG_PREFIX} vendored ${basename} is malformed`, {
      length: body.length,
      firstChars: body.slice(0, 8),
    });
    return unavailable(basename);
  }

  const origin = resolveOrigin(req);
  if (origin === null) return unavailable(basename);

  const preamble = buildBashPreamble({
    STACKBERTH_CONSOLE_API_BASE_URL: origin,
    STACKBERTH_HOST_CLUSTER_ID: id,
  });
  // Strip the body's own shebang (LF or CRLF) so the preamble's stays on
  // line 1. A future editor save with CRLF would otherwise leak a stray
  // first-line through to the agent.
  const stripped = body.replace(/^#![^\r\n]*\r?\n/, "");
  return new Response(preamble + stripped, {
    status: 200,
    headers: {
      "content-type": "text/x-shellscript; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function isValidScriptBody(body: string): boolean {
  return body.length > 0 && body.startsWith("#!");
}

// Origin precedence: pinned env > x-forwarded > request URL.
// STACKBERTH_PUBLIC_ORIGIN is REQUIRED in production: a bootstrapping box
// with a forged x-forwarded-host on a direct pod hit would otherwise
// have its handback (Tailscale authkey + K3s join token + kubeconfig)
// redirected to an attacker-controlled URL. Outside production the
// header fallback is fine (dev compose + ad-hoc curl) but logs noisily.
// Validated as an http(s) URL; malformed values return null so the route
// returns 503 rather than baking a bad origin into the agent preamble.
function resolveOrigin(req: Request): string | null {
  const pinned = readPinnedOrigin();
  if (pinned === null && process.env.NODE_ENV === "production") {
    console.error(
      `${LOG_PREFIX} STACKBERTH_PUBLIC_ORIGIN unset in production; refusing to trust forwarded headers`,
    );
    return null;
  }
  const raw = pinned ?? readForwardedOrigin(req);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    console.error(`${LOG_PREFIX} resolved origin is not a URL`, { raw });
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    console.error(`${LOG_PREFIX} origin has non-http protocol`, {
      protocol: parsed.protocol,
    });
    return null;
  }
  return `${parsed.protocol}//${parsed.host}`;
}

function readPinnedOrigin(): string | null {
  const pinned = process.env.STACKBERTH_PUBLIC_ORIGIN;
  if (!pinned) return null;
  return pinned.replace(/\/+$/, "");
}

function readForwardedOrigin(req: Request): string {
  const host =
    req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const proto =
    req.headers.get("x-forwarded-proto") ??
    new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

function buildBashPreamble(env: Record<string, string>): string {
  const lines = ["#!/usr/bin/env bash"];
  for (const [k, v] of Object.entries(env)) {
    lines.push(`export ${k}=${shellQuote(v)}`);
  }
  // trailing empty element + join produces a single newline after the
  // last export, so the body starts on its own line after we strip its
  // shebang.
  lines.push("");
  return lines.join("\n");
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function badRequest(reason: string): Response {
  return new Response(reason, {
    status: 400,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function unavailable(basename: ScriptBasename): Response {
  const kind = basename === "install.sh" ? "install" : "join";
  return new Response(`${kind} script unavailable`, {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
