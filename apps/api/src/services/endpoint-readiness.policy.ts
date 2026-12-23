// Pure decision logic for endpoint readiness: what counts as serving, how to
// describe a failed probe, and how long to wait between probes. No IO and no
// imports that reach the database or a provider SDK, so both the inline
// watcher and the durable workflow can share it and it can be tested without
// standing anything up.

export const ENDPOINT_READINESS_TIMING = {
  pollIntervalMs: 4_000,
  requestTimeoutMs: 6_000,
  timeoutMs: 8 * 60 * 1000,
} as const;

export type EndpointProbe = { status: number | null; error?: string };

// Cloudflare 52x family + standard 502/503/504 gateway errors. Everything
// else - including a 404 or a 500 - proves the app answered, which is what
// readiness means here; whether it answered correctly is the tenant's code.
const ENDPOINT_NOT_READY_STATUSES: ReadonlySet<number> = new Set([
  502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530,
]);

export function isEndpointServing(status: number): boolean {
  return status > 0 && !ENDPOINT_NOT_READY_STATUSES.has(status);
}

export function describeProbe(probe: EndpointProbe): string {
  if (probe.status !== null) {
    return `waiting for the edge/certificate to finish (last response: ${probe.status})`;
  }
  return `waiting for DNS + TLS to come online (${probe.error})`;
}

// The inline watcher polls on a flat interval because it is already holding a
// process. A durable run instead pays one engine round-trip per step, so a
// flat 4s over the 8 minute budget would burn ~120 probe steps on every
// deploy. This keeps the first probes fast - the common case is an endpoint
// that is already live - then backs off, covering the same budget in ~19
// steps. Deterministic by construction: a durable handler must reach the same
// step ids on every replay pass, so the schedule cannot read the clock.
export function buildPollSchedule(
  totalMs: number,
  firstIntervalMs: number,
  maxIntervalMs: number,
): number[] {
  const schedule: number[] = [];
  let elapsed = 0;
  let interval = firstIntervalMs;

  while (elapsed < totalMs) {
    schedule.push(interval);
    elapsed += interval;
    interval = Math.min(interval * 2, maxIntervalMs);
  }

  return schedule;
}
