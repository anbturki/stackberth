// Bounded wait on live-status refresh calls that talk to the host K8s /
// ArgoCD APIs. When the tailnet path to the control plane is slow or
// down, bun's fetch sits at ~28s on TCP connect. Page loads call these
// from the request critical path, so we cap them and let SSE catch up
// later (cluster-events / cluster-activity push the real status when
// the host comes back).

const TIMEOUT_SENTINEL = Symbol("host-verify-timeout");
type TimeoutSentinel = typeof TIMEOUT_SENTINEL;

export const VERIFY_TIMEOUT_MS = 2500;

// Race `task` against a deadline. Returns the resolved value, or the
// sentinel if the deadline hits first. Callers check `isTimeout(result)`
// and skip the post-verify write.
export async function raceVerifyTimeout<T>(
  task: Promise<T>,
  ms: number = VERIFY_TIMEOUT_MS,
): Promise<T | TimeoutSentinel> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<TimeoutSentinel>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT_SENTINEL), ms);
  });
  try {
    return await Promise.race([task, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function isVerifyTimeout<T>(
  v: T | TimeoutSentinel,
): v is TimeoutSentinel {
  return v === TIMEOUT_SENTINEL;
}
