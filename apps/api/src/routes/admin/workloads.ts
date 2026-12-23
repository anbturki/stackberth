// Platform-admin-only: cross-org listing of deployment namespaces, derived
// from the desired-state DB (project x environment). Read-only; the legacy
// per-org `cluster` rows + resource-overrides live under /api/admin/clusters.

import { Elysia } from "elysia";
import { adminPlugin } from "../../plugins/admin.plugin";
import { adminWorkloadsService } from "../../services/admin-workloads.service";

export const adminWorkloadsRoute = new Elysia({
  prefix: "/api/admin/workloads",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get("/", async () => adminWorkloadsService.listNamespaces(), {
    requirePlatformAdmin: true,
    detail: {
      summary: "Cross-org deployment namespaces (admin only)",
      security: [{ bearerAuth: [] }],
    },
  });
