const MAX_ANSWER_BYTES = 256 * 1024;
const TOO_MANY_REQUESTS = 429;

export type Send = (url: string, init: RequestInit) => Promise<Response>;

export type ProviderAnswer = {
  status: number;
  headers: Headers;
  body: string;
};

export type ProviderRequest = (
  provider: string,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<ProviderAnswer>;

export class UnreachableError extends Error {}

export function unexpectedAnswer(provider: string, { status }: ProviderAnswer) {
  return new UnreachableError(
    `Unexpected answer from ${provider} (status ${status}).`,
  );
}

async function readBody(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_ANSWER_BYTES) break;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createProviderRequest(
  send: Send,
  signal: AbortSignal,
): ProviderRequest {
  const exchange = async (
    provider: string,
    ...[url, init]: Parameters<Send>
  ) => {
    try {
      const response = await send(url, { ...init, redirect: "manual", signal });
      const { status, headers } = response;
      return { status, headers, body: await readBody(response) };
    } catch {
      // The cause can quote the request, and with it a key.
      throw new UnreachableError(
        signal.aborted
          ? `No answer in time from ${provider}.`
          : `Could not reach ${provider}.`,
      );
    }
  };

  return async (provider, url, init) => {
    const headers = { "user-agent": "stackberth", ...init.headers };
    const answer = await exchange(provider, url, { ...init, headers });
    if (answer.status >= 500 || answer.status === TOO_MANY_REQUESTS) {
      throw unexpectedAnswer(provider, answer);
    }
    return answer;
  };
}

export function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
