import * as tenantSvc from "@aliturki/stackberth-auth/tenant";
import {
  getPostgresClient,
  TENANT_NOTIFY_CHANNEL,
} from "@aliturki/stackberth-db";

let listenerStarted = false;

export function startTenantListener(): void {
  if (listenerStarted) return;
  listenerStarted = true;

  const sql = getPostgresClient();
  sql
    .listen(TENANT_NOTIFY_CHANNEL, (raw: string) => {
      handleNotify(raw);
    })
    .catch((err) => {
      // One-shot model: a subscribe failure here means a Pod restart is the
      // recovery path. postgres-js auto-reconnects on transient drops once
      // the initial subscribe succeeded; this catch is for cold-boot races.
      console.error(
        "[tenant-listener] subscribe failed; restart pod to recover",
        err instanceof Error ? err.message : err,
      );
    });
}

function parseHosts(raw: string): string[] | null {
  const payload: unknown = JSON.parse(raw);
  if (typeof payload !== "object" || payload === null) return null;
  const hosts = (payload as { hosts?: unknown }).hosts;
  if (!Array.isArray(hosts)) return null;
  return hosts.filter((h): h is string => typeof h === "string");
}

function handleNotify(raw: string): void {
  try {
    const hosts = parseHosts(raw);
    if (!hosts) return;
    for (const host of new Set(hosts)) {
      tenantSvc.invalidateTenantHost(host);
    }
  } catch (err) {
    console.warn(
      "[tenant-listener] bad payload",
      err instanceof Error ? err.message : err,
    );
  }
}
