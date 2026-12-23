import type { CloudflareClient } from "./client";

export type DnsRecordType = "A" | "AAAA" | "CNAME" | "TXT";

export type DnsRecord = {
  id: string;
  type: DnsRecordType;
  name: string;
  content: string;
  ttl: number;
  proxied: boolean;
};

type CreateInput = {
  type: DnsRecordType;
  name: string;
  content: string;
  ttl?: number;
  proxied?: boolean;
  comment?: string;
};

type UpdateInput = Partial<CreateInput>;

function basePath(zoneId: string): string {
  return `/zones/${zoneId}/dns_records`;
}

export async function createDnsRecord(
  client: CloudflareClient,
  zoneId: string,
  input: CreateInput,
): Promise<DnsRecord> {
  return client.request<DnsRecord>(basePath(zoneId), {
    method: "POST",
    body: input,
  });
}

export async function getDnsRecord(
  client: CloudflareClient,
  zoneId: string,
  id: string,
): Promise<DnsRecord> {
  return client.request<DnsRecord>(`${basePath(zoneId)}/${id}`);
}

// PATCH is documented as partial-update; safer than PUT (which replaces the whole record).
export async function patchDnsRecord(
  client: CloudflareClient,
  zoneId: string,
  id: string,
  patch: UpdateInput,
): Promise<DnsRecord> {
  return client.request<DnsRecord>(`${basePath(zoneId)}/${id}`, {
    method: "PATCH",
    body: patch,
  });
}

export async function deleteDnsRecord(
  client: CloudflareClient,
  zoneId: string,
  id: string,
): Promise<void> {
  await client.request<{ id: string }>(`${basePath(zoneId)}/${id}`, {
    method: "DELETE",
  });
}

// CF returns the matching records list under result; this is the dedupe entry
// point used by sync to find pre-existing records that share our target name
// (e.g. created out-of-band before we tracked the id).
export async function listDnsRecordsByName(
  client: CloudflareClient,
  zoneId: string,
  name: string,
): Promise<DnsRecord[]> {
  const q = new URLSearchParams({ name, per_page: "50" });
  return client.request<DnsRecord[]>(`${basePath(zoneId)}?${q.toString()}`);
}
