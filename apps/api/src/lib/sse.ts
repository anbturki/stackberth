// Server-Sent Events helper. Returns a Response whose body streams
// SSE-formatted events until the client disconnects.
//
// `setup(emit, signal)` is called once when the stream opens; it should
// wire up subscribers and return a teardown function. The teardown runs
// on client disconnect (request abort) or stream cancel.

export interface SseEvent {
  event?: string;
  data: unknown;
  id?: string;
}

const HEARTBEAT_MS = 15_000;
const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  // Disables proxy buffering (nginx + similar). Browsers ignore it.
  "X-Accel-Buffering": "no",
};

export function sseResponse(
  request: Request,
  setup: (emit: (event: SseEvent) => void, signal: AbortSignal) => () => void,
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const abortController = new AbortController();

      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          closed = true;
        }
      };

      const emit: (e: SseEvent) => void = (e) => {
        safeEnqueue(encoder.encode(formatEvent(e)));
      };

      const heartbeat = setInterval(() => {
        safeEnqueue(encoder.encode(":hb\n\n"));
      }, HEARTBEAT_MS);

      const teardown = setup(emit, abortController.signal);

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        try {
          teardown();
        } catch {
          /* ignore teardown errors */
        }
        abortController.abort();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      // Browser closed the tab / navigated away.
      request.signal.addEventListener("abort", close);
    },
    cancel() {
      // No-op: the request.signal listener handles teardown.
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

function formatEvent({ event, data, id }: SseEvent): string {
  let out = "";
  if (id) out += `id: ${id}\n`;
  if (event) out += `event: ${event}\n`;
  const payload = typeof data === "string" ? data : JSON.stringify(data);
  // Per spec each newline in `data` needs its own `data:` line.
  for (const line of payload.split("\n")) out += `data: ${line}\n`;
  out += "\n";
  return out;
}
