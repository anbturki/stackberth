// Flip a host cluster's reach mode and resync its app + registry DNS.
//
//   bun scripts/set-cluster-reach.ts --slug acme --mode public-ip \
//     [--ips 1.2.3.4,5.6.7.8] [--apply]
//
// Dry-run by default. --ips seeds ingressPublicIps for when the apiserver is
// unreachable from the caller (the DNS sync falls back to stored IPs); the
// node-IP heartbeat self-freshens them afterwards.

import {
  CLUSTER_REACH_MODES,
  type ClusterReachMode,
} from "@aliturki/stackberth-common/constants";
import { hostClustersRepository } from "@aliturki/stackberth-db";
import { syncHostClusterAppDns } from "../src/services/host-cluster-app-dns.service";

function arg(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i > -1 ? (process.argv[i + 1] ?? null) : null;
}

const slug = arg("--slug");
const mode = arg("--mode");
const ips = (arg("--ips") ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const apply = process.argv.includes("--apply");

if (!slug || !mode || !CLUSTER_REACH_MODES.includes(mode as ClusterReachMode)) {
  console.error(
    `usage: bun scripts/set-cluster-reach.ts --slug <slug> --mode <${CLUSTER_REACH_MODES.join("|")}> [--ips a,b] [--apply]`,
  );
  process.exit(1);
}

const rows = await hostClustersRepository.listAll();
const row = rows.find((r) => r.slug === slug);
if (!row) {
  console.error(`host cluster not found: ${slug}`);
  process.exit(1);
}

console.log({
  cluster: { id: row.id, slug: row.slug, state: row.bootstrapState },
  current: { reachMode: row.reachMode, ingressPublicIps: row.ingressPublicIps },
  next: { reachMode: mode, ingressPublicIps: ips.length > 0 ? ips : undefined },
});

if (!apply) {
  console.log("dry run only; re-run with --apply to flip + resync DNS");
  process.exit(0);
}

const updated = await hostClustersRepository.update({
  id: row.id,
  reachMode: mode,
  ...(ips.length > 0 ? { ingressPublicIps: ips } : {}),
});
if (!updated) {
  console.error("update failed");
  process.exit(1);
}
const result = await syncHostClusterAppDns(updated);
console.log("dns sync:", JSON.stringify(result));
process.exit(0);
