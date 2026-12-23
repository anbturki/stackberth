// Smoke for the durable dispatch path against the live engine. Typecheck
// cannot catch either failure this covers: an API key that does not
// authenticate, and an app whose runner never registered its workflows. In
// the second case every dispatched job would sit queued with nothing to
// execute it, and the build's Endpoint step would hang - the exact stuck
// state durable execution was adopted to remove.
//
// Skips (78) when the engine is unconfigured, which is the supported local
// setup: the dispatcher falls back to inline and there is no engine to probe.

import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import { createClient } from "@duraton/sdk/client";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}`);
    process.exit(78);
  }
  return value;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const ENGINE_URL = requireEnv("DURATON_ENGINE_URL");
const API_KEY = requireEnv("DURATON_API_KEY");
const APP = process.env.DURATON_APP ?? "stackberth-console";

async function main(): Promise<void> {
  const duraton = createClient({ engineUrl: ENGINE_URL, apiKey: API_KEY });

  console.log("[1] engine reachable and key authenticates ...");
  const health = await duraton.health();
  assert(health.status === "ok", `engine reported status "${health.status}"`);

  console.log("[2] endpoint-readiness workflow registered for the app ...");
  const workflows = await duraton.workflows.list();
  const expected = DURABLE_JOB_KIND["endpoint-readiness"];
  const match = workflows.find(
    (workflow) => workflow.name === expected && workflow.app === APP,
  );
  assert(
    match,
    `no workflow "${expected}" registered under app "${APP}" - is the api runner connected?`,
  );

  console.log("[3] workflow retries are configured ...");
  assert(
    match.maxAttempts > 1,
    `workflow "${expected}" has maxAttempts ${match.maxAttempts}; a single attempt means a transient failure loses the job`,
  );

  console.log("");
  console.log("OK - durable-dispatch smoke");
}

await main();
