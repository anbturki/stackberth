import { Elysia } from "elysia";
import { authPlugin } from "../plugins/auth.plugin";
import { workspacesService } from "../services/workspaces.service";

export const workspacesRoute = new Elysia({
  prefix: "/api/workspaces",
  tags: ["workspace"],
})
  .use(authPlugin)
  .get(
    "/",
    ({ user, hostTenantId, orgId }) =>
      workspacesService.listForUser(user.id, hostTenantId, orgId),
    {
      auth: true,
      detail: {
        summary:
          "List the caller's workspaces in the current tenant (active flagged)",
        security: [{ bearerAuth: [] }],
      },
    },
  );
