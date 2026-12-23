// Periodic sweep that advances a BYO custom domain's status as Cloudflare
// validates ownership + issues the edge cert. Cloudflare exposes no webhook
// for custom-hostname transitions, so poll every pending domain on an interval
// (event-driven would replace this if a webhook lands). Fail-safe: no-op when
// the app zone token is unset.

import { cloudflare } from "@aliturki/stackberth-core/clients";
import { servicesRepository } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import {
  readCustomDomainEnv,
  refreshCustomDomainStatus,
} from "./service-custom-domain.service";

const LOG_PREFIX = "[custom-domain-reconciler]";
const INITIAL_DELAY_MS = 15_000;
const RECONCILE_INTERVAL_MS = 2 * 60 * 1000;

let started = false;

export function startServiceCustomDomainStatusReconciler(): void {
  if (started) return;
  started = true;
  setTimeout(() => {
    void runOnce().catch((err: unknown) =>
      console.error(`${LOG_PREFIX} initial pass failed`, errorMessage(err)),
    );
  }, INITIAL_DELAY_MS);
  setInterval(() => {
    void runOnce().catch((err: unknown) =>
      console.error(`${LOG_PREFIX} periodic pass failed`, errorMessage(err)),
    );
  }, RECONCILE_INTERVAL_MS);
}

async function runOnce(): Promise<void> {
  const env = readCustomDomainEnv();
  if (!env) {
    console.info(`${LOG_PREFIX} disabled (app zone token/id unset)`);
    return;
  }
  const pending = await servicesRepository.listPendingCustomDomains();
  if (pending.length === 0) return;

  const client = cloudflare.createCloudflareClient(env.apiToken);
  let updated = 0;
  let failed = 0;
  for (const service of pending) {
    try {
      const next = await refreshCustomDomainStatus(service, client, env.zoneId);
      if (next !== service.customDomainStatus) updated++;
    } catch (err) {
      failed++;
      console.warn(
        `${LOG_PREFIX} poll failed`,
        { serviceId: service.id },
        errorMessage(err),
      );
    }
  }
  console.info(`${LOG_PREFIX} swept`, {
    pending: pending.length,
    updated,
    failed,
  });
}
