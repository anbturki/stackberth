// Smoke for the spend-cap pause mechanism. Pure (no DB/network).
// Pins the two things a scale-to-zero pause depends on: (1) the reconcile plan -
// a should-pause workspace stops its live apps and leaves already-paused ones
// alone, and clearing the breach resumes only the paused ones; (2) the deploy
// synth - a paused service's Deployment is pinned to replicas 0 (nothing scales
// it back up because the caller drops the HPA/scale-to-zero).

import { synthesizeDeployment } from "@aliturki/stackberth-core/manifest";
import { planPauseResume } from "../src/services/spend-cap-reconciler.service";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function eq<T>(actual: T, expected: T, msg: string): void {
  assert(
    actual === expected,
    `${msg}: expected ${String(expected)}, got ${String(actual)}`,
  );
}

const services = [
  { id: "s1", slug: "web", paused: false },
  { id: "s2", slug: "api", paused: false },
  { id: "s3", slug: "worker", paused: true },
];

async function main() {
  console.log(
    "[1] should-pause: stop the running ones, skip already-paused ...",
  );
  const pausePlan = planPauseResume(services, true);
  eq(pausePlan.toPause.length, 2, "toPause count");
  eq(
    pausePlan.toPause.map((s) => s.slug).join(","),
    "web,api",
    "toPause slugs",
  );
  eq(pausePlan.toResume.length, 0, "toResume count when pausing");

  console.log("[2] breach cleared: resume only the paused one ...");
  const resumePlan = planPauseResume(services, false);
  eq(resumePlan.toResume.length, 1, "toResume count");
  eq(resumePlan.toResume[0]?.slug, "worker", "toResume slug");
  eq(resumePlan.toPause.length, 0, "toPause count when resuming");

  console.log("[3] idempotent: all-paused + should-pause is a no-op ...");
  const noop = planPauseResume(
    services.map((s) => ({ ...s, paused: true })),
    true,
  );
  eq(noop.toPause.length, 0, "no re-pause");
  eq(noop.toResume.length, 0, "no resume while pausing");

  console.log("[4] paused synth pins the Deployment to 0 replicas ...");
  const paused = synthesizeDeployment({
    serviceId: "s1",
    serviceSlug: "web",
    organizationId: "org",
    organizationSlug: "acme",
    namespace: "default",
    networkScope: "public",
    imageRef: "registry/web@sha256:abc",
    port: 3000,
    replicas: 3,
    paused: true,
  });
  eq(paused.spec?.replicas, 0, "paused replicas");

  console.log("[5] not paused keeps its replicas ...");
  const live = synthesizeDeployment({
    serviceId: "s1",
    serviceSlug: "web",
    organizationId: "org",
    organizationSlug: "acme",
    namespace: "default",
    networkScope: "public",
    imageRef: "registry/web@sha256:abc",
    port: 3000,
    replicas: 3,
  });
  eq(live.spec?.replicas, 3, "live replicas");

  console.log("");
  console.log("OK - spend-cap-pause smoke (5/5 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
