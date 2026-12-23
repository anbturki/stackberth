// Smoke for the pod-less build recovery decision (decideMissingPodTransition).
// When a build's Pod is gone, the orchestrator must recover a terminal outcome
// from the Job's status counters instead of looping forever (the root cause of
// the "logs not available / pod not found" report). This locks the 4 branches:
// succeeded, failed, Job-reclaimed (fail closed), and still-running (leave
// in-flight). Pure (no DB/network).

import { BUILD_JOB_STATUS } from "@aliturki/stackberth-common/schemas";
import { decideMissingPodTransition } from "../src/services/build-orchestrator.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function main() {
  console.log(
    "[1] Job succeeded -> terminal SUCCEEDED (deploy can proceed) ...",
  );
  const ok = decideMissingPodTransition({ outcome: "succeeded" });
  assert(ok?.status === BUILD_JOB_STATUS.SUCCEEDED, "succeeded -> SUCCEEDED");
  assert(ok?.message === null, "succeeded carries no failure message");

  console.log("[2] Job failed -> terminal FAILED with a reason ...");
  const failed = decideMissingPodTransition({ outcome: "failed" });
  assert(failed?.status === BUILD_JOB_STATUS.FAILED, "failed -> FAILED");
  assert(
    typeof failed?.message === "string" && failed.message.length > 0,
    "failed carries a user-facing reason",
  );

  console.log("[3] Job reclaimed (null) -> fail closed, never left stuck ...");
  const gone = decideMissingPodTransition(null);
  assert(gone?.status === BUILD_JOB_STATUS.FAILED, "job gone -> FAILED");
  assert(
    typeof gone?.message === "string" && gone.message.length > 0,
    "reclaimed carries a user-facing reason",
  );

  console.log(
    "[4] Job exists but no outcome yet -> leave in-flight (null) ...",
  );
  assert(
    decideMissingPodTransition({ outcome: null }) === null,
    "running Job must not be prematurely marked terminal",
  );

  console.log("");
  console.log("OK - build-missing-pod-decision smoke");
}

main();
