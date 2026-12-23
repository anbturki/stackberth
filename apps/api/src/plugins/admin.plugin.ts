// Platform-admin macro. Opt-in per route via `{ requirePlatformAdmin: true }`.
// Reads `user.role` from the Better Auth session (the admin plugin attaches
// it). Handlers destructure `{ session, user, orgId }` from context.
// Short-circuits 401 (no session) / 400 (no active org) / 403 (not admin).

import { auth as betterAuth } from "@aliturki/stackberth-auth";
import { PLATFORM_ADMIN_ROLE } from "@aliturki/stackberth-common/constants";
import { Elysia } from "elysia";

export const adminPlugin = new Elysia({ name: "admin-plugin" }).macro(
  "requirePlatformAdmin",
  {
    async resolve({ request, status }) {
      const session = await betterAuth.api.getSession({
        headers: request.headers,
      });
      if (!session) return status(401, { error: "unauthenticated" });
      const orgId = session.session.activeOrganizationId;
      if (!orgId) return status(400, { error: "no active organization" });
      if (session.user.role !== PLATFORM_ADMIN_ROLE) {
        return status(403, { error: "platform admin required" });
      }
      return {
        session: session.session,
        user: session.user,
        orgId,
      };
    },
  },
);
