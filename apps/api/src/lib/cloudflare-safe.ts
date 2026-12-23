import { cloudflare } from "@aliturki/stackberth-core/clients";
import { errorMessage } from "./errors";
import { HTTP_NOT_FOUND } from "./http-status";

// List/delete wrappers shared by the DNS-record reconcilers. List failures
// degrade to an empty set (reconcile is best-effort); delete swallows 404 (the
// record is already gone). `logPrefix` tags the owning service in logs.

export async function safeListDnsRecordsByName(
  client: cloudflare.CloudflareClient,
  zoneId: string,
  name: string,
  logPrefix: string,
): Promise<cloudflare.DnsRecord[]> {
  try {
    return await cloudflare.listDnsRecordsByName(client, zoneId, name);
  } catch (err) {
    console.warn(
      `${logPrefix} list-by-name failed name=${name}`,
      errorMessage(err),
    );
    return [];
  }
}

// Returns true when the record is gone (deleted now or already absent / 404),
// false when the delete genuinely errored.
export async function safeDeleteDnsRecord(
  client: cloudflare.CloudflareClient,
  zoneId: string,
  id: string,
  logPrefix: string,
): Promise<boolean> {
  try {
    await cloudflare.deleteDnsRecord(client, zoneId, id);
    return true;
  } catch (err) {
    if (
      err instanceof cloudflare.CloudflareHttpError &&
      err.status === HTTP_NOT_FOUND
    ) {
      return true;
    }
    console.error(
      `${logPrefix} delete failed cfDnsRecordId=${id}`,
      errorMessage(err),
    );
    return false;
  }
}
