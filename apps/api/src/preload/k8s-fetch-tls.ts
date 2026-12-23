// Bun fetch ignores the `agent` RequestInit option (Bun #18157, #19754).
// @kubernetes/client-node v1.x passes `{ agent }` for client-cert mTLS; under
// Bun the agent is silently dropped, so the request goes out unauthenticated
// and the apiserver returns 401.
//
// Bun's fetch does support client certs via the non-standard `tls: { cert,
// key, ca }` option. Wrapping globalThis.fetch to translate `agent` -> `tls`
// covers any call path that goes through the global fetch. (Calls that
// import from node-fetch directly need a separate solution; the k8s watch
// path uses applyTlsOptions() in our own wrapper instead.)

type AgentLike = {
  options?: { cert?: unknown; key?: unknown; ca?: unknown };
};
type FetchInit = RequestInit & { agent?: AgentLike; tls?: unknown };

const originalFetch = globalThis.fetch;

function translateAgentToTls(init?: FetchInit): FetchInit | undefined {
  if (!init?.agent) return init;
  const opts = init.agent.options;
  if (!opts || (!opts.cert && !opts.key)) return init;
  const { agent: _drop, ...rest } = init;
  return {
    ...rest,
    tls: { cert: opts.cert, key: opts.key, ca: opts.ca },
  } as FetchInit;
}

globalThis.fetch = (async (url: string | URL | Request, init?: FetchInit) =>
  originalFetch(url, translateAgentToTls(init))) as unknown as typeof fetch;
