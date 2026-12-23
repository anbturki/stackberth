// Manual smoke against the live Tailscale API. Provide the bootstrap
// credentials in the environment:
//
//   bun run packages/core/src/clients/tailscale/smoke.ts
//
// Exits 0 on full success; 1 on any failure with a clear error.
// Side effect: creates and deletes ONE OAuth client tagged tag:smoke-test.

import { createTailscaleClient } from "./index";

async function main() {
  const clientId = process.env.TAILSCALE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.TAILSCALE_OAUTH_CLIENT_SECRET;
  const tailnet = process.env.TAILSCALE_TAILNET;
  if (!clientId || !clientSecret || !tailnet) {
    console.error(
      "Missing TAILSCALE_OAUTH_CLIENT_ID / TAILSCALE_OAUTH_CLIENT_SECRET / TAILSCALE_TAILNET",
    );
    process.exit(1);
  }

  const ts = createTailscaleClient({ clientId, clientSecret, tailnet });

  console.log(`[1/5] GET /tailnet/${tailnet}/acl ...`);
  const acl = await ts.acl.get();
  console.log(
    `      etag=${acl.etag} content[0..80]=${JSON.stringify(acl.content.slice(0, 80))}`,
  );

  console.log("[2/5] Create throwaway OAuth client (tag:smoke-test) ...");
  const created = await ts.oauthClients.create({
    description: "stackberth smoke",
    scopes: ["devices:read"],
    tags: ["tag:smoke-test"],
  });
  console.log(`      id=${created.id}`);

  console.log("[3/5] List OAuth clients, expect the new one ...");
  const list = await ts.oauthClients.list();
  const found = list.find((k) => k.id === created.id);
  if (!found) {
    console.error("FAIL: created client not in list response");
    process.exit(1);
  }
  console.log(`      list returned ${list.length} clients, found ours`);

  console.log(`[4/5] Delete OAuth client ${created.id} ...`);
  await ts.oauthClients.delete(created.id);

  console.log("[5/5] List again, expect the client to be gone ...");
  const list2 = await ts.oauthClients.list();
  const stillThere = list2.find((k) => k.id === created.id);
  if (stillThere) {
    console.error("FAIL: client still in list after delete");
    process.exit(1);
  }
  console.log(`      list returned ${list2.length} clients, ours is gone`);
  console.log("SMOKE OK");
}

main().catch((err) => {
  console.error("SMOKE FAIL:", err);
  process.exit(1);
});
