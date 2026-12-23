// MCP workspace selection: persist, non-member rejection, and revocation clear.
// Idempotent. Direct DB + service, no external deps.

import { PLATFORM_TENANT_ID } from "@aliturki/stackberth-common/constants";
import {
  getDb,
  mcpWorkspaceSelectionRepository as sel,
} from "@aliturki/stackberth-db";
import { member, organization, user } from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";
import { HttpError } from "../src/lib/errors";
import { mcpWorkspaceService } from "../src/services/mcp-workspace.service";

const S = "smoke-mcpws";
const uA = `${S}-userA`;
const uB = `${S}-userB`;
const oA = `${S}-orgA`;
const oB = `${S}-orgB`;

const db = getDb();

async function seed(): Promise<void> {
  for (const [id, email] of [
    [uA, `${uA}@example.test`],
    [uB, `${uB}@example.test`],
  ] as const) {
    await db
      .insert(user)
      .values({ id, name: id, email, emailVerified: true })
      .onConflictDoNothing();
  }
  const now = new Date();
  for (const id of [oA, oB]) {
    await db
      .insert(organization)
      .values({
        id,
        name: id,
        slug: id,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      })
      .onConflictDoNothing();
  }
  for (const [uid, oid] of [
    [uA, oA],
    [uB, oB],
  ] as const) {
    await db
      .insert(member)
      .values({
        id: `${uid}-${oid}`,
        userId: uid,
        organizationId: oid,
        role: "member",
        createdAt: now,
      })
      .onConflictDoNothing();
  }
}

async function cleanup(): Promise<void> {
  for (const uid of [uA, uB]) {
    await db.delete(member).where(eq(member.userId, uid));
    await db.delete(user).where(eq(user.id, uid));
  }
  for (const oid of [oA, oB]) {
    await db.delete(organization).where(eq(organization.id, oid));
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  await mcpWorkspaceService.select(uA, oA);
  assert((await sel.get(uA)) === oA, "select persists the chosen workspace");

  let rejected = false;
  try {
    await mcpWorkspaceService.select(uA, oB);
  } catch (e) {
    rejected = e instanceof HttpError && e.status === 403;
  }
  assert(rejected, "non-member org is rejected (403)");
  assert((await sel.get(uA)) === oA, "rejected select leaves prior selection");

  // Simulate afterRemoveMember: losing membership in oA clears only that row.
  await sel.clear(uA, oA);
  assert(
    (await sel.get(uA)) === null,
    "clear drops the selection (revocation)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-workspace smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
}
process.exit(ok ? 0 : 1);
