import { getDb } from "@aliturki/stackberth-db";
import {
  member,
  organization as orgTable,
} from "@aliturki/stackberth-db/schema";
import { createId } from "@paralleldrive/cuid2";

const PERSONAL_ORG_SLUG_MAX = 30;
const FALLBACK_NAME = "Personal";

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, PERSONAL_ORG_SLUG_MAX) || "user"
  );
}

function pickOrgName(name: string | null | undefined, email: string): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  return email.split("@")[0] || FALLBACK_NAME;
}

export async function createPersonalOrg(input: {
  userId: string;
  name: string | null | undefined;
  email: string;
  tenantId: string;
}): Promise<string> {
  const db = getDb();
  const orgName = pickOrgName(input.name, input.email);
  const slug = `${slugify(orgName)}-${createId().slice(0, 6)}`;
  const orgId = createId();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(orgTable).values({
      id: orgId,
      name: orgName,
      slug,
      tenantId: input.tenantId,
      createdAt: now,
    });
    await tx.insert(member).values({
      id: createId(),
      organizationId: orgId,
      userId: input.userId,
      role: "owner",
      createdAt: now,
    });
  });
  return orgId;
}
