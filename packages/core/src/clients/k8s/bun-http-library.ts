// Bun + @kubernetes/client-node mTLS workaround.
//
// The SDK's IsomorphicFetchHttpLibrary imports `fetch` from "node-fetch"
// directly. Under Bun, node-fetch is shimmed and silently drops the
// `https.Agent` (cert/key/ca), so client-cert auth on K3s returns 401.
// (Bun issues #10642, #23985, #7332, #14417.) Bun's native fetch only
// honors mTLS via the non-standard top-level `tls: { cert, key, ca }`.
//
// This HttpLibrary swaps node-fetch for globalThis.fetch and translates the
// agent's TLS options into `tls`. Pair with createK8sClient(), which assigns
// it onto every API client's configuration.httpApi.

import {
  type HttpLibrary,
  Observable,
  type RequestContext,
  ResponseContext,
} from "@kubernetes/client-node";

type AgentLikeOptions = {
  cert?: string | Buffer;
  key?: string | Buffer;
  ca?: string | Buffer;
  rejectUnauthorized?: boolean;
};

type AgentLike = { options?: AgentLikeOptions };

type BunFetchInit = RequestInit & {
  tls?: {
    cert?: string | Buffer;
    key?: string | Buffer;
    ca?: string | Buffer;
    rejectUnauthorized?: boolean;
  };
};

function agentToTls(agent: AgentLike | undefined): BunFetchInit["tls"] {
  const o = agent?.options;
  if (!o) return undefined;
  if (!o.cert && !o.key && !o.ca && o.rejectUnauthorized === undefined) {
    return undefined;
  }
  const tls: BunFetchInit["tls"] = {};
  if (o.cert) tls.cert = o.cert;
  if (o.key) tls.key = o.key;
  if (o.ca) tls.ca = o.ca;
  if (o.rejectUnauthorized !== undefined) {
    tls.rejectUnauthorized = o.rejectUnauthorized;
  }
  return tls;
}

export class BunHttpLibrary implements HttpLibrary {
  send(request: RequestContext): Observable<ResponseContext> {
    const promise = (async () => {
      const init: BunFetchInit = {
        method: request.getHttpMethod().toString(),
        body: request.getBody() as RequestInit["body"],
        headers: request.getHeaders(),
        signal: request.getSignal(),
      };
      const tls = agentToTls(request.getAgent() as AgentLike | undefined);
      if (tls) init.tls = tls;

      const resp = await fetch(request.getUrl(), init as RequestInit);

      const headers: Record<string, string> = {};
      resp.headers.forEach((value, name) => {
        headers[name] = value;
      });

      return new ResponseContext(resp.status, headers, {
        text: () => resp.clone().text(),
        binary: async () => Buffer.from(await resp.arrayBuffer()),
      });
    })();

    return new Observable(promise);
  }
}
