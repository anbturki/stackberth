export type FetchOptions = { headers?: HeadersInit };

// Treaty reads headers from the SECOND arg's top-level `.headers` (it spreads
// them into the final headers object); anything nested under `fetch:` is
// overridden and never reaches the upstream. It also spreads as a plain
// object, so a `Headers` instance silently disappears - flatten to a record.
//
// Inbound Next.js request headers carry Content-Type/Content-Length/Host
// from the calling context (e.g. a server-action POST is text/plain) - if we
// forward them, Treaty's own application/json + correct upstream host get
// overridden. Strip those.
const STRIP = new Set([
  "content-type",
  "content-length",
  "host",
  "connection",
  "transfer-encoding",
]);

function sanitize(headers: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(headers).forEach((value, key) => {
    if (!STRIP.has(key.toLowerCase())) out[key] = value;
  });
  return out;
}

export const withHeaders = (options?: FetchOptions) =>
  options?.headers ? { headers: sanitize(options.headers) } : undefined;
