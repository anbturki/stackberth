// Org-scoped repository for ProviderCredential rows. Routes consume services,
// services consume this; nothing else touches `db` for these rows directly.
// Encrypts payloads on write, decrypts only inside getDecryptedPayload.

import {
  CREDENTIAL_AUTH_METHOD,
  type CredentialAuthMethod,
  type CredentialPayload,
  type CredentialStatus,
  type OrgId,
  PROVIDER_KIND,
  type ProviderCredential,
  type ProviderId,
  type ProviderKind,
} from "@aliturki/stackberth-common/schemas";
import { and, eq } from "drizzle-orm";
import { getDb } from "../client";
import { decryptPayload, encryptPayload } from "../crypto";
import { organization } from "../schema/auth";
import { providerCredentials } from "../schema/providers";

export type CreateProviderCredentialInput = {
  orgId: OrgId;
  kind: ProviderKind;
  label: string;
  account: string;
  authMethod: CredentialAuthMethod;
  payload: CredentialPayload;
};

// Narrower than Drizzle's inferred select type: we constrain kind, authMethod,
// status to the canonical zod-schema unions. Dates remain JS Date objects
// here (Drizzle native); the route layer serializes to ISO strings at the
// HTTP boundary (apps/api/src/lib/serialize.ts) since zod 4's toJSONSchema
// can't represent Date.
export type ProviderCredentialRow = Omit<
  ProviderCredential,
  "createdAt" | "lastUsedAt"
> & {
  createdAt: Date;
  lastUsedAt: Date | null;
};

const publicColumns = {
  id: providerCredentials.id,
  orgId: providerCredentials.orgId,
  kind: providerCredentials.kind,
  label: providerCredentials.label,
  account: providerCredentials.account,
  authMethod: providerCredentials.authMethod,
  status: providerCredentials.status,
  createdAt: providerCredentials.createdAt,
  lastUsedAt: providerCredentials.lastUsedAt,
};

export const providerCredentialRepository = {
  async create(
    input: CreateProviderCredentialInput,
  ): Promise<ProviderCredentialRow> {
    const db = getDb();
    const payloadEncryptedB64 = await encryptPayload(
      JSON.stringify(input.payload),
    );
    const [row] = await db
      .insert(providerCredentials)
      .values({
        orgId: input.orgId,
        kind: input.kind,
        label: input.label,
        account: input.account,
        authMethod: input.authMethod,
        payloadEncryptedB64,
        status: "unverified",
      })
      .returning(publicColumns);
    if (!row) throw new Error("insert returned no row");
    return row as ProviderCredentialRow;
  },

  async listByOrg(orgId: OrgId): Promise<ProviderCredentialRow[]> {
    const db = getDb();
    const rows = await db
      .select(publicColumns)
      .from(providerCredentials)
      .where(eq(providerCredentials.orgId, orgId));
    return rows as ProviderCredentialRow[];
  },

  async getDecryptedPayload(
    id: ProviderId,
    orgId: OrgId,
  ): Promise<CredentialPayload | null> {
    const db = getDb();
    const [row] = await db
      .select({ payloadEncryptedB64: providerCredentials.payloadEncryptedB64 })
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.id, id),
          eq(providerCredentials.orgId, orgId),
        ),
      )
      .limit(1);
    if (!row) return null;
    const json = await decryptPayload(row.payloadEncryptedB64);
    return JSON.parse(json) as CredentialPayload;
  },

  async deleteById(id: ProviderId, orgId: OrgId): Promise<void> {
    const db = getDb();
    await db
      .delete(providerCredentials)
      .where(
        and(
          eq(providerCredentials.id, id),
          eq(providerCredentials.orgId, orgId),
        ),
      );
  },

  // Distinct org IDs that have at least one credential of (kind, authMethod).
  // Used by reconcilers that scan every org with a GitHub installation.
  async listOrgsWithCredential(
    kind: ProviderKind,
    authMethod: CredentialAuthMethod,
  ): Promise<string[]> {
    const db = getDb();
    const rows = await db
      .selectDistinct({ orgId: providerCredentials.orgId })
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.kind, kind),
          eq(providerCredentials.authMethod, authMethod),
        ),
      );
    return rows.map((r) => r.orgId);
  },

  // Returns the existing credential row whose decrypted payload matches the
  // given installation id, or null. Used by the GitHub install callback to
  // dedupe re-installs (GitHub re-fires Setup URL on every reinstall;
  // without dedupe we accumulate duplicate provider_credentials rows for
  // the same installation).
  async findByGithubInstallationId(
    orgId: OrgId,
    installationId: number,
  ): Promise<ProviderCredentialRow | null> {
    const db = getDb();
    const rows = await db
      .select()
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.orgId, orgId),
          eq(providerCredentials.kind, PROVIDER_KIND.GITHUB),
          eq(
            providerCredentials.authMethod,
            CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
          ),
        ),
      );
    for (const row of rows) {
      try {
        const json = await decryptPayload(row.payloadEncryptedB64);
        const p = JSON.parse(json) as CredentialPayload;
        if (
          p.kind === CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION &&
          p.installationId === installationId
        ) {
          return row as ProviderCredentialRow;
        }
      } catch {
        // Skip rows with bad ciphertext (key rotated, corrupt, etc.) -
        // they're not actionable here.
      }
    }
    return null;
  },

  async getById(
    id: ProviderId,
    orgId: OrgId,
  ): Promise<ProviderCredentialRow | null> {
    const db = getDb();
    const [row] = await db
      .select(publicColumns)
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.id, id),
          eq(providerCredentials.orgId, orgId),
        ),
      )
      .limit(1);
    return (row as ProviderCredentialRow) ?? null;
  },

  async updateStatus(
    id: ProviderId,
    orgId: OrgId,
    status: CredentialStatus,
  ): Promise<ProviderCredentialRow | null> {
    const db = getDb();
    const [row] = await db
      .update(providerCredentials)
      .set({ status })
      .where(
        and(
          eq(providerCredentials.id, id),
          eq(providerCredentials.orgId, orgId),
        ),
      )
      .returning(publicColumns);
    return (row as ProviderCredentialRow) ?? null;
  },

  async touchLastUsed(id: ProviderId): Promise<void> {
    const db = getDb();
    await db
      .update(providerCredentials)
      .set({ lastUsedAt: new Date() })
      .where(eq(providerCredentials.id, id));
  },

  // Org-scoped, filtered to GitHub-App installations only. Used by the
  // GitHub install banner + the tenant `/api/github/installations` route.
  async listGithubInstallationsByOrg(
    orgId: OrgId,
  ): Promise<ProviderCredentialRow[]> {
    const db = getDb();
    const rows = await db
      .select(publicColumns)
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.orgId, orgId),
          eq(providerCredentials.kind, PROVIDER_KIND.GITHUB),
          eq(
            providerCredentials.authMethod,
            CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
          ),
        ),
      );
    return rows as ProviderCredentialRow[];
  },

  // Cross-org listing for the admin `/api/admin/github/installations` route.
  // Joined with organization to surface org name without a per-row lookup.
  async listAllGithubInstallationsWithOrg(): Promise<
    GithubInstallationAdminRow[]
  > {
    const db = getDb();
    const rows = await db
      .select({
        id: providerCredentials.id,
        orgId: providerCredentials.orgId,
        kind: providerCredentials.kind,
        label: providerCredentials.label,
        account: providerCredentials.account,
        authMethod: providerCredentials.authMethod,
        status: providerCredentials.status,
        createdAt: providerCredentials.createdAt,
        lastUsedAt: providerCredentials.lastUsedAt,
        orgName: organization.name,
        orgSlug: organization.slug,
      })
      .from(providerCredentials)
      .leftJoin(organization, eq(providerCredentials.orgId, organization.id))
      .where(
        and(
          eq(providerCredentials.kind, PROVIDER_KIND.GITHUB),
          eq(
            providerCredentials.authMethod,
            CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
          ),
        ),
      );
    return rows.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      kind: r.kind as ProviderKind,
      label: r.label,
      account: r.account,
      authMethod: r.authMethod as CredentialAuthMethod,
      status: r.status as CredentialStatus,
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
      orgName: r.orgName ?? "(unknown org)",
      orgSlug: r.orgSlug ?? "",
    }));
  },
};

// Admin-only join shape. No payloadEncryptedB64 (intentional: it never
// crosses the API boundary). Returned by listAllGithubInstallationsWithOrg.
export type GithubInstallationAdminRow = Omit<
  ProviderCredentialRow,
  // payloadEncryptedB64 is never on ProviderCredentialRow either; this
  // omission documents the join result lacks the encrypted column.
  never
> & {
  orgName: string;
  orgSlug: string;
};
