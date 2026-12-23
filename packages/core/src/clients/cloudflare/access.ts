import type { CloudflareClient } from "./client";
import { CloudflareHttpError } from "./types";

// Zero Trust Access: the edge gate in front of a host cluster's API server
// hostname. A service token identifies the console; an Access application binds
// a policy admitting that token to the hostname the tunnel serves.
//
// https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/

export type AccessServiceToken = {
  id: string;
  name: string;
  client_id: string;
  // Returned ONLY by the create call. Cloudflare never discloses it again, so
  // a caller that does not persist it here has to rotate the token to recover.
  client_secret?: string;
  duration?: string;
  created_at?: string;
};

export type AccessApplication = {
  id: string;
  name: string;
  domain: string;
  type?: string;
  session_duration?: string;
};

// One include rule. `service_token` admits exactly one token; the broader
// `any_valid_service_token` is deliberately not modelled - admitting every
// token in the account to a cluster's API server would let any one tenant's
// credential open another's.
type AccessIncludeRule = { service_token: { token_id: string } };

type AccessPolicyInput = {
  name: string;
  // "non_identity" is the API spelling of the dashboard's "Service Auth"
  // action. Any other decision makes Access prompt for an identity-provider
  // login, which a machine caller cannot satisfy - the request fails with a
  // redirect to the login page rather than an auth error.
  decision: "non_identity";
  include: AccessIncludeRule[];
};

export type DeleteAccessResult = "deleted" | "not_found";

export type AccessServiceTokenCredentials = {
  clientId: string;
  clientSecret: string;
};

// Headers a machine caller presents to pass an Access non-identity policy.
// Names are fixed by Cloudflare and case-insensitive on the wire:
// https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
export function accessServiceTokenHeaders(
  creds: AccessServiceTokenCredentials,
): Record<string, string> {
  return {
    "CF-Access-Client-Id": creds.clientId,
    "CF-Access-Client-Secret": creds.clientSecret,
  };
}

function serviceTokenBase(accountId: string): string {
  return `/accounts/${accountId}/access/service_tokens`;
}

function applicationBase(accountId: string): string {
  return `/accounts/${accountId}/access/apps`;
}

// POST /accounts/{account_id}/access/service_tokens
// The response carries client_secret exactly once - persist it before returning.
// https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/service_tokens/methods/create/
export async function createAccessServiceToken(
  client: CloudflareClient,
  accountId: string,
  name: string,
  duration?: string,
): Promise<AccessServiceToken> {
  const body: Record<string, unknown> = { name };
  if (duration) body.duration = duration;
  return client.request<AccessServiceToken>(serviceTokenBase(accountId), {
    method: "POST",
    body,
  });
}

// DELETE /accounts/{account_id}/access/service_tokens/{token_id}
// 404 swallowed for idempotency (cascade-clean on cluster teardown).
export async function deleteAccessServiceToken(
  client: CloudflareClient,
  accountId: string,
  tokenId: string,
): Promise<DeleteAccessResult> {
  return deleteIgnoringMissing(
    client,
    `${serviceTokenBase(accountId)}/${tokenId}`,
  );
}

// POST /accounts/{account_id}/access/apps
//
// The policy is declared inline rather than created separately and referenced,
// so the application and its policy share one lifecycle: deleting the app
// removes the rule with it, and there is no orphan policy to reconcile.
export async function createAccessApplication(
  client: CloudflareClient,
  accountId: string,
  input: {
    name: string;
    hostname: string;
    serviceTokenId: string;
    sessionDuration?: string;
  },
): Promise<AccessApplication> {
  const policy: AccessPolicyInput = {
    name: `${input.name} service token`,
    decision: "non_identity",
    include: [{ service_token: { token_id: input.serviceTokenId } }],
  };
  const body: Record<string, unknown> = {
    type: "self_hosted",
    name: input.name,
    domain: input.hostname,
    policies: [policy],
  };
  if (input.sessionDuration) body.session_duration = input.sessionDuration;
  return client.request<AccessApplication>(applicationBase(accountId), {
    method: "POST",
    body,
  });
}

// DELETE /accounts/{account_id}/access/apps/{app_id}
export async function deleteAccessApplication(
  client: CloudflareClient,
  accountId: string,
  appId: string,
): Promise<DeleteAccessResult> {
  return deleteIgnoringMissing(
    client,
    `${applicationBase(accountId)}/${appId}`,
  );
}

// GET /accounts/{account_id}/access/apps
// Used to make provisioning re-entrant: a retried bringup finds the existing
// application for the hostname instead of creating a duplicate.
export async function findAccessApplicationByHostname(
  client: CloudflareClient,
  accountId: string,
  hostname: string,
): Promise<AccessApplication | null> {
  const apps = await client.request<AccessApplication[]>(
    applicationBase(accountId),
  );
  return apps.find((app) => app.domain === hostname) ?? null;
}

async function deleteIgnoringMissing(
  client: CloudflareClient,
  path: string,
): Promise<DeleteAccessResult> {
  try {
    await client.request<unknown>(path, { method: "DELETE" });
    return "deleted";
  } catch (e) {
    if (e instanceof CloudflareHttpError && e.status === 404) {
      return "not_found";
    }
    throw e;
  }
}
