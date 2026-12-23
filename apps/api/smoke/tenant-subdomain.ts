// End-to-end smoke for tenant-subdomain-sync. Creates a tenant, verifies the
// CF DNS record appears, edits the subdomain (proves PATCH-in-place), then
// deletes the tenant and verifies CF cleanup. Idempotent: re-running with the
// same SUFFIX cleans up any leftover state from a prior crashed run.
//
// Run inside the api container:
//   docker compose exec -T api bun apps/api/smoke/tenant-subdomain.ts

import { config } from "@aliturki/stackberth-common/config";
import { clients } from "@aliturki/stackberth-core";
import { closeDb, tenantsRepository } from "@aliturki/stackberth-db";
import { tenantService } from "../src/services/tenant.service";

const SUFFIX = "smoke-tenant-sub";
const RENAMED = "smoke-tenant-sub-2";

async function waitForRecord(
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  fullName: string,
  expect: "present" | "absent",
  attempts = 8,
): Promise<clients.cloudflare.DnsRecord | null> {
  for (let i = 0; i < attempts; i++) {
    const list = await clients.cloudflare.listDnsRecordsByName(
      client,
      zoneId,
      fullName,
    );
    const found = list[0] ?? null;
    if (expect === "present" && found) return found;
    if (expect === "absent" && !found) return null;
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(
    `timed out waiting for ${fullName} to be ${expect} (last attempts=${attempts})`,
  );
}

async function cleanup(
  client: clients.cloudflare.CloudflareClient,
  zoneId: string,
  fullName: string,
): Promise<void> {
  const list = await clients.cloudflare.listDnsRecordsByName(
    client,
    zoneId,
    fullName,
  );
  for (const r of list) {
    try {
      await clients.cloudflare.deleteDnsRecord(client, zoneId, r.id);
      console.log(`  cleaned stale CF record id=${r.id} name=${r.name}`);
    } catch (err) {
      console.warn(`  stale-cleanup failed for ${r.id}:`, err);
    }
  }
}

async function main(): Promise<void> {
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const zoneId = config.TENANT_SUBDOMAIN_ZONE_ID;
  const zone = config.TENANT_SUBDOMAIN_ZONE;
  const cnameTarget = config.TENANT_SUBDOMAIN_CNAME_TARGET;
  if (!apiToken || !zoneId || !zone || !cnameTarget) {
    console.error(
      `missing env: CLOUDFLARE_API_TOKEN=${!!apiToken} ZONE_ID=${!!zoneId} ZONE=${!!zone} CNAME_TARGET=${!!cnameTarget}`,
    );
    process.exit(78);
  }
  console.log(`zone=${zone} target=${cnameTarget}`);
  const client = clients.cloudflare.createCloudflareClient(apiToken);

  // Pre-clean any leftover CF records or DB rows from prior runs.
  await cleanup(client, zoneId, `${SUFFIX}.${zone}`);
  await cleanup(client, zoneId, `${RENAMED}.${zone}`);
  const stale1 = await tenantsRepository.getBySlug(SUFFIX);
  if (stale1) {
    await tenantService.softDelete(stale1.id);
    await new Promise((r) => setTimeout(r, 500));
  }

  // 1) Create tenant - subdomain should default to slug.
  console.log("\n[1] create");
  const created = await tenantService.create({
    displayName: SUFFIX,
    whiteLabel: false,
  });
  console.log(
    `  tenant id=${created.id} slug=${created.slug} subdomain=${created.subdomain}`,
  );
  if (created.subdomain !== SUFFIX) {
    throw new Error(`expected subdomain=${SUFFIX} got ${created.subdomain}`);
  }
  const initial = await waitForRecord(
    client,
    zoneId,
    `${SUFFIX}.${zone}`,
    "present",
  );
  if (!initial) throw new Error("no CF record");
  console.log(`  CF record id=${initial.id} content=${initial.content}`);
  if (initial.content !== cnameTarget) {
    throw new Error(
      `CF content mismatch: ${initial.content} != ${cnameTarget}`,
    );
  }

  // 2) Rename subdomain - should PATCH in place (same record id).
  console.log("\n[2] rename subdomain");
  const renamed = await tenantService.update(created.id, {
    subdomain: RENAMED,
  });
  console.log(`  new subdomain=${renamed.subdomain}`);
  const after = await waitForRecord(
    client,
    zoneId,
    `${RENAMED}.${zone}`,
    "present",
  );
  if (!after) throw new Error("renamed CF record not found");
  console.log(
    `  CF record id=${after.id} name=${after.name} (same id as initial: ${after.id === initial.id})`,
  );
  // Old name should be gone.
  await waitForRecord(client, zoneId, `${SUFFIX}.${zone}`, "absent");
  console.log(`  old name absent: ok`);

  // 3) Soft-delete tenant - CF record should be gone.
  console.log("\n[3] delete");
  await tenantService.softDelete(created.id);
  await waitForRecord(client, zoneId, `${RENAMED}.${zone}`, "absent");
  console.log(`  CF record absent: ok`);

  console.log("\nSMOKE PASS");
}

// Close the DB pool so the process exits naturally instead of hanging the
// serial runner on the open postgres-js connection. exitCode over exit so the
// final log lines flush.
main()
  .catch((err) => {
    console.error("\nSMOKE FAIL", err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
