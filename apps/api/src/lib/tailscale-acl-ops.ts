import type { clients } from "@aliturki/stackberth-core";
import Hjson from "hjson";

type TailscaleClient = ReturnType<
  typeof clients.tailscale.createTailscaleClient
>;

type Grant = {
  src?: string[];
  dst?: string[];
  ip?: string[];
  [k: string]: unknown;
};

type AclShape = {
  tagOwners?: Record<string, string[]>;
  grants?: Grant[];
  acls?: unknown[];
  tests?: unknown[];
  [k: string]: unknown;
};

function isSelfGrant(grant: Grant, tag: string): boolean {
  const onlyTag = (arr: string[] | undefined) =>
    arr?.length === 1 && arr[0] === tag;
  return onlyTag(grant.src) && onlyTag(grant.dst);
}

function serialize(acl: AclShape): string {
  return Hjson.stringify(acl, { quotes: "all", separator: true });
}

// Pure: add the cluster's tagOwner + intra-tag self-grant to the ACL text.
// Returns the next ACL text, or null when both are already present (no write
// needed). Exported for unit coverage; production goes through
// ensureClusterTagPolicy.
export function applyClusterTagPolicy(
  content: string,
  tag: string,
  owners: string[],
): string | null {
  const parsed = Hjson.parse(content) as AclShape;

  const tagOwners: Record<string, string[]> = { ...(parsed.tagOwners ?? {}) };
  const existingOwners = tagOwners[tag] ?? [];
  const mergedOwners = Array.from(new Set([...existingOwners, ...owners]));

  const grants: Grant[] = [...(parsed.grants ?? [])];
  const hasGrant = grants.some((g) => isSelfGrant(g, tag));

  const ownersChanged = mergedOwners.length !== existingOwners.length;
  if (!ownersChanged && hasGrant) return null;

  tagOwners[tag] = mergedOwners;
  if (!hasGrant) grants.push({ src: [tag], dst: [tag], ip: ["*"] });
  return serialize({ ...parsed, tagOwners, grants });
}

// Pure: drop the cluster's tagOwner + self-grant. Returns null when neither is
// present. Both go in one result so Tailscale never sees a grant pointing at a
// removed tagOwner mid-write.
export function stripClusterTagPolicy(
  content: string,
  tag: string,
): string | null {
  const parsed = Hjson.parse(content) as AclShape;

  const tagOwners: Record<string, string[]> = { ...(parsed.tagOwners ?? {}) };
  const hadOwner = tag in tagOwners;
  delete tagOwners[tag];

  const grants: Grant[] = parsed.grants ?? [];
  const keptGrants = grants.filter((g) => !isSelfGrant(g, tag));

  if (!hadOwner && keptGrants.length === grants.length) return null;
  return serialize({ ...parsed, tagOwners, grants: keptGrants });
}

// A cluster's tailnet policy is two coupled entries keyed on its per-cluster
// tag: a tagOwner (so the bootstrap client + admins can assign the tag) and an
// intra-tag self-grant (so the cluster's own nodes can reach each other on the
// tailnet - the k3s worker->server join rides this). They are set in ONE ACL
// write so the half-applied state (tagOwner without grant) can never exist:
// that exact gap silently blocks a worker join until the grant is added.
//
// Idempotent. ETag/If-Match makes a concurrent write surface as a Tailscale 412
// the caller can retry instead of a silent clobber. Operator-authored comments
// in the ACL are dropped on round-trip; once console is the writer the ACL is
// machine-managed and that's acceptable.
export async function ensureClusterTagPolicy(
  ts: TailscaleClient,
  tag: string,
  owners: string[],
): Promise<void> {
  const { etag, content } = await ts.acl.get();
  const next = applyClusterTagPolicy(content, tag, owners);
  if (next === null) return;
  await ts.acl.set(next, { ifMatch: etag || undefined });
}

// Reverse of ensureClusterTagPolicy: a retired cluster leaves no orphaned
// policy (the ACL would grow unbounded otherwise) and a same-named re-bootstrap
// starts clean.
export async function removeClusterTagPolicy(
  ts: TailscaleClient,
  tag: string,
): Promise<void> {
  const { etag, content } = await ts.acl.get();
  const next = stripClusterTagPolicy(content, tag);
  if (next === null) return;
  await ts.acl.set(next, { ifMatch: etag || undefined });
}
