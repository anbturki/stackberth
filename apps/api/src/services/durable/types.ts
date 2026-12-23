import type { DurableDispatcherKind } from "@aliturki/stackberth-common/constants";
import type { DurableJob } from "./jobs";

// Hands off responsibility for running a job to completion. Resolving means
// the job was accepted, not that the work finished - callers return to their
// request without waiting. Implementations must not throw for transport
// reasons: losing background work is worse than running it a second time, so
// an adapter that cannot accept a job degrades to one that can.
export interface DurableDispatcher {
  readonly kind: DurableDispatcherKind;
  dispatch(job: DurableJob): Promise<void>;
}
