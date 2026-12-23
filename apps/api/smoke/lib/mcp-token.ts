import { auth } from "@aliturki/stackberth-auth";
import {
  mcpIssuer,
  mcpResource,
} from "@aliturki/stackberth-auth/public-origin";

const SMOKE_CLIENT_ID = "smoke-client";
const ONE_HOUR_SECONDS = 3_600;

const issued = new Map<string, string>();

// Signs the access token a real sign-in would end with, and remembers it under
// a readable label.
export async function issueMcpToken(
  label: string,
  {
    userId,
    scopes,
    expiresInSeconds = ONE_HOUR_SECONDS,
  }: { userId: string; scopes: string; expiresInSeconds?: number },
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const { token } = await auth.api.signJWT({
    body: {
      payload: {
        iss: mcpIssuer,
        aud: mcpResource,
        sub: userId,
        azp: SMOKE_CLIENT_ID,
        scope: scopes,
        iat: now,
        exp: now + expiresInSeconds,
      },
    },
  });
  issued.set(label, token);
}

export function bearer(label: string): string {
  const token = issued.get(label);
  if (!token) throw new Error(`no token issued for ${label}`);
  return `Bearer ${token}`;
}
