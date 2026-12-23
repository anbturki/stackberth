// Docker Distribution Token Auth spec: https://distribution.github.io/distribution/spec/auth/token/
import { registry } from "@aliturki/stackberth-core/clients";
import { Elysia } from "elysia";
import { hostClusterRowForOrg } from "../lib/host-cluster-registry";
import { resolveRegistry } from "../services/registry";

type RegistryAccessAction = registry.RegistryAccessAction;
type RegistryAccessClaim = registry.RegistryAccessClaim;

import * as z from "zod";

function parseScope(raw: string): RegistryAccessClaim | null {
  const parts = raw.split(":");
  if (parts.length < 3) return null;
  const [type, name, actionsRaw] = parts;
  if (type !== "repository") return null;
  if (!name || !actionsRaw) return null;
  const actions: RegistryAccessAction[] = actionsRaw
    .split(",")
    .map((a) => a.trim())
    .filter((a): a is RegistryAccessAction => a === "push" || a === "pull");
  if (actions.length === 0) return null;
  return { type: "repository", name, actions };
}

// Repository names are "<orgId>/<service>"; the orgId is the first path
// segment. All requested scopes in one exchange belong to the same org (zot
// requests per-repo), so the first parseable scope's orgId routes the tenant.
function orgIdFromScopes(scopes: RegistryAccessClaim[]): string | null {
  for (const s of scopes) {
    const orgId = s.name.split("/")[0];
    if (orgId) return orgId;
  }
  return null;
}

function isGranted(
  requested: RegistryAccessClaim,
  granted: RegistryAccessClaim[],
): boolean {
  for (const action of requested.actions) {
    const ok = granted.some(
      (g) => nameCovers(g.name, requested.name) && g.actions.includes(action),
    );
    if (!ok) return false;
  }
  return true;
}

function nameCovers(granted: string, requested: string): boolean {
  if (granted === requested) return true;
  if (granted.endsWith("/*")) {
    const prefix = granted.slice(0, -1); // keep the trailing "/"
    return requested.startsWith(prefix);
  }
  return false;
}

const TOKEN_TTL_SECONDS = 5 * 60;

function challenge(): Response {
  return new Response(
    JSON.stringify({
      errors: [{ code: "UNAUTHORIZED", message: "basic auth required" }],
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": 'Basic realm="stackberth-registry"',
      },
    },
  );
}

type IssuedToken = { token: string; expiresAt: Date };

// Exchange a long-lived registry JWT (the dockerconfigjson password) for a
// short-lived token scoped to the requested repos. The token server is a
// single shared console endpoint (the realm zot advertises points here, not at
// the per-tenant registry host), so the tenant is resolved from the requested
// repository scope: name is "<orgId>/<service>", orgId -> tenant -> active host
// cluster picks the verifying key. Isolation is preserved by verifying the
// presented long-lived token against THAT tenant's key; another tenant's token
// won't verify. Returns null on any failure (caller answers with a challenge).
async function issueScopedToken(
  longLivedToken: string,
  scopeStrings: string[],
): Promise<IssuedToken | null> {
  const requested = scopeStrings
    .map(parseScope)
    .filter((s): s is RegistryAccessClaim => s !== null);

  const orgId = orgIdFromScopes(requested);
  if (!orgId) return null;

  let resolved: Awaited<ReturnType<typeof resolveRegistry>>;
  try {
    const hostCluster = await hostClusterRowForOrg(orgId);
    resolved = await resolveRegistry(hostCluster);
  } catch (_err) {
    return null;
  }

  let granted: RegistryAccessClaim[];
  let subject: string;
  try {
    const verified = await registry.verifyRegistryToken(
      longLivedToken,
      resolved.verifier,
    );
    granted = verified.access;
    subject = verified.subject;
  } catch (_err) {
    return null;
  }

  // sub is the audit trail in zot's access logs; reject anonymous.
  if (!subject) return null;

  const authorizedAccess = requested.filter((r) => isGranted(r, granted));

  // Empty authorizedAccess -> empty-access token -> zot returns 403.
  return registry.issueRegistryToken(
    { subject, access: authorizedAccess, ttlSeconds: TOKEN_TTL_SECONDS },
    resolved.signer,
  );
}

function tokenPayload({ token, expiresAt }: IssuedToken) {
  return {
    token,
    access_token: token,
    expires_in: TOKEN_TTL_SECONDS,
    issued_at: new Date().toISOString(),
    expires_at: expiresAt.toISOString(),
  };
}

function scopesFromQuery(scope: string | string[] | undefined): string[] {
  if (Array.isArray(scope)) return scope;
  return scope ? [scope] : [];
}

export const registryRoute = new Elysia({
  prefix: "/api/registry",
  tags: ["registry"],
})
  // GET realm: long-lived token presented as basic-auth password
  // (https://distribution.github.io/distribution/spec/auth/token/).
  .get(
    "/token",
    async ({ request, query }) => {
      const authHeader = request.headers.get("authorization") ?? "";
      if (!authHeader.toLowerCase().startsWith("basic ")) return challenge();
      const decoded = Buffer.from(authHeader.slice(6), "base64").toString(
        "utf8",
      );
      const colon = decoded.indexOf(":");
      if (colon < 0) return challenge();
      const longLivedToken = decoded.slice(colon + 1);
      if (!longLivedToken) return challenge();

      const issued = await issueScopedToken(
        longLivedToken,
        scopesFromQuery(query?.scope),
      );
      if (!issued) return challenge();
      return tokenPayload(issued);
    },
    {
      auth: false,
      query: z
        .object({
          service: z.string().max(128).optional(),
          scope: z
            .union([z.string().max(256), z.array(z.string().max(256)).max(50)])
            .optional(),
          client_id: z.string().max(128).optional(),
          offline_token: z.string().max(32).optional(),
          account: z.string().max(128).optional(),
        })
        .optional(),
      detail: {
        summary:
          "Docker Registry Token realm (GET): exchanges a long-lived registry JWT (basic-auth password) for a short-lived scoped token.",
        tags: ["registry"],
      },
    },
  )
  // OAuth2 token endpoint: containerd/Docker POST this form FIRST and only fall
  // back to the GET realm on 4xx, so answering it here avoids a wasted round
  // trip per layer pull (https://distribution.github.io/distribution/spec/auth/oauth/).
  // The long-lived token is the form's password (grant_type=password) or
  // refresh_token; scope is one space-separated field.
  .post(
    "/token",
    async ({ body }) => {
      const longLivedToken = body?.password || body?.refresh_token || "";
      if (!longLivedToken) return challenge();
      const scopeStrings = (body?.scope ?? "").split(/\s+/).filter(Boolean);

      const issued = await issueScopedToken(longLivedToken, scopeStrings);
      if (!issued) return challenge();
      return tokenPayload(issued);
    },
    {
      auth: false,
      body: z
        .object({
          grant_type: z.string().max(32).optional(),
          service: z.string().max(128).optional(),
          scope: z.string().max(2048).optional(),
          client_id: z.string().max(128).optional(),
          username: z.string().max(128).optional(),
          password: z.string().optional(),
          refresh_token: z.string().optional(),
        })
        .optional(),
      detail: {
        summary:
          "Docker Registry OAuth2 token endpoint (POST): exchanges a long-lived registry JWT (form password/refresh_token) for a short-lived scoped token.",
        tags: ["registry"],
      },
    },
  );
