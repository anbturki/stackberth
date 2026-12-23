import { TENANT_ID_HEADER } from "@aliturki/stackberth-common/constants";

// Record a new user's ORIGIN tenant (where they first signed up), resolved from
// the request host. Informational only - it does NOT gate access (a global user
// may sign in on any host; the org they act under is resolved per host tenant).
// tenantBeforeHook stamps TENANT_ID_HEADER on every auth request and user.create
// runs in that same context, so it's readable here across email-OTP + Google +
// password. Absent header -> return nothing -> tenantId stays null.
export const userCreateBefore = async (
  _user: unknown,
  context: { headers?: Headers | null } | null | undefined,
): Promise<{ data: { tenantId: string } } | undefined> => {
  const tenantId = context?.headers?.get(TENANT_ID_HEADER);
  if (!tenantId) return;
  return { data: { tenantId } };
};
