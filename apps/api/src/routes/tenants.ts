import * as tenantSvc from "@aliturki/stackberth-auth/tenant";
import { config } from "@aliturki/stackberth-common/config";
import { Elysia } from "elysia";
import * as z from "zod";

// Public tenant endpoints (no auth). Admin tenant CRUD lives in
// routes/admin/tenants.ts.
export const tenantsRoute = new Elysia({
  prefix: "/api/tenants",
  tags: ["tenants"],
}).get(
  "/brand",
  async ({ query }) => {
    // The brand themes the sign-in page, which renders before any session
    // exists - so this is public. Resolves by request host (falling back to
    // the platform tenant) and returns only the brand-safe fields.
    const row =
      (await tenantSvc.resolveTenantByHost(query.host)) ??
      (await tenantSvc.getPlatformTenant());
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      displayName: row.displayName,
      logoUrl: row.logoUrl,
      primaryColor: row.primaryColor,
      secondaryColor: row.secondaryColor,
      whiteLabel: row.whiteLabel,
      googleSignIn: Boolean(
        config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET,
      ),
    };
  },
  {
    query: z.object({ host: z.string().optional() }),
    detail: {
      summary:
        "Resolve the tenant brand for a request host (public; themes the sign-in page).",
    },
  },
);
