// Locks extractBuildFailureReason: terminal errors are extracted, transient
// retried errors yield null (safety property: recovered builds never surface stale errors).

import { extractBuildFailureReason } from "../src/services/build-orchestrator.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function main() {
  console.log("[1] terminal `failed to solve` is extracted, HTML stripped ...");
  const log413 = [
    "2026-07-03T05:09:27.360Z #36 ERROR: error writing layer blob: 413 Payload Too Large: <html>",
    "2026-07-03T05:09:27.360Z <head><title>413 Payload Too Large</title></head>",
    "2026-07-03T05:09:27.362Z error: failed to solve: error writing layer blob: unexpected status from PUT request: 413 Payload Too Large: <html>",
    "2026-07-03T05:09:27.362Z <head><title>413 Payload Too Large</title></head>",
  ].join("\n");
  const r413 = extractBuildFailureReason(log413);
  assert(r413 !== null, "413 build should yield a reason");
  assert(
    r413?.includes("error writing layer blob") === true,
    "413 reason should carry the real message",
  );
  assert(
    r413?.includes("<html>") === false,
    "413 reason must not include the HTML dump",
  );

  console.log("[2] a real compile failure shows the exact cause ...");
  const compileLog = [
    "#12 12.3 npm ERR! build failed",
    '#12 ERROR: process "/bin/sh -c npm run build" did not complete successfully: exit code: 1',
    'error: failed to solve: process "/bin/sh -c npm run build" did not complete successfully: exit code: 1',
  ].join("\n");
  assert(
    extractBuildFailureReason(compileLog) ===
      'process "/bin/sh -c npm run build" did not complete successfully: exit code: 1',
    "compile failure should surface the exact command + exit code",
  );

  console.log("[3] a RETRIED-then-recovered transient yields null ...");
  const recoveredLog = [
    "#36 236.1 error: error writing layer blob: 413 Payload Too Large: retrying in 2s",
    "#36 writing layer sha256:530650d5 152.8s done",
    "#36 DONE 251.1s",
    ">>> Stackberth build done",
  ].join("\n");
  assert(
    extractBuildFailureReason(recoveredLog) === null,
    "a transient error that recovered must NOT surface a message",
  );

  console.log("[4] a clean success log yields null ...");
  assert(
    extractBuildFailureReason(">>> Stackberth build done\n#17 DONE 8.6s") ===
      null,
    "a successful build must not produce a failure reason",
  );

  console.log("[5] `#<n> ERROR:` is the fallback when no failed-to-solve ...");
  assert(
    extractBuildFailureReason(
      "#8 ERROR: failed to compute cache key: not found",
    ) === "failed to compute cache key: not found",
    "vertex ERROR should be used when buildctl printed no terminal line",
  );

  console.log("");
  console.log("OK - build-failure-reason smoke");
}

main();
