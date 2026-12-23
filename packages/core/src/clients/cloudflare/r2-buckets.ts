import type { CloudflareClient } from "./client";
import {
  CloudflareHttpError,
  type R2Bucket,
  type R2BucketLocationHint,
} from "./types";

export type CreateR2BucketInput = {
  accountId: string;
  name: string;
  locationHint?: R2BucketLocationHint;
  jurisdiction?: "default" | "eu" | "fedramp";
};

// POST /accounts/{account_id}/r2/buckets
// https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/create/
export async function createR2Bucket(
  client: CloudflareClient,
  input: CreateR2BucketInput,
): Promise<R2Bucket> {
  const body: { name: string; locationHint?: R2BucketLocationHint } = {
    name: input.name,
  };
  if (input.locationHint) body.locationHint = input.locationHint;
  const headers: Record<string, string> = {};
  if (input.jurisdiction) headers["cf-r2-jurisdiction"] = input.jurisdiction;
  return client.request<R2Bucket>(`/accounts/${input.accountId}/r2/buckets`, {
    method: "POST",
    body,
    headers,
  });
}

export type DeleteR2BucketInput = {
  accountId: string;
  name: string;
  jurisdiction?: "default" | "eu" | "fedramp";
};

export type DeleteR2BucketResult = "deleted" | "not_found" | "not_empty";

// DELETE /accounts/{account_id}/r2/buckets/{bucket_name}
// https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/delete/
// 404 is swallowed (idempotent). CF's exact behavior on non-empty bucket is
// undocumented at the URL above; we treat 409 OR an error body that mentions
// the bucket isn't empty as "not_empty". The substring check is defensive
// belt-and-braces until live verify confirms the precise status + body.
export async function deleteR2Bucket(
  client: CloudflareClient,
  input: DeleteR2BucketInput,
): Promise<DeleteR2BucketResult> {
  const headers: Record<string, string> = {};
  if (input.jurisdiction) headers["cf-r2-jurisdiction"] = input.jurisdiction;
  try {
    await client.request<unknown>(
      `/accounts/${input.accountId}/r2/buckets/${encodeURIComponent(input.name)}`,
      { method: "DELETE", headers },
    );
    return "deleted";
  } catch (e) {
    if (e instanceof CloudflareHttpError) {
      if (e.status === 404) return "not_found";
      if (e.status === 409) return "not_empty";
      const body = e.body.toLowerCase();
      if (body.includes("not empty") || body.includes("bucketnotempty")) {
        return "not_empty";
      }
    }
    throw e;
  }
}
