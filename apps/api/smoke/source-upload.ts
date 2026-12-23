// End-to-end smoke for the source-archive store. Exercises
// the S3-compatible adapter directly against the live store (R2):
//   1. issueUploadUrl -> presigned PUT
//   2. PUT bytes to that URL
//   3. head -> verifies the object size matches what we sent
//   4. delete -> head again returns null (cleaned up)
//
// No console API / auth needed - it drives the @aliturki/stackberth-core port. Idempotent:
// a fresh random key each run, deleted at the end.
//
// Required env (exits 78 / skip if unset):
//   SOURCE_ARCHIVE_ENDPOINT, SOURCE_ARCHIVE_BUCKET,
//   SOURCE_ARCHIVE_ACCESS_KEY_ID, SOURCE_ARCHIVE_SECRET_ACCESS_KEY

import { sourceStore } from "@aliturki/stackberth-core/clients";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function main() {
  if (!sourceStore.isSourceArchiveConfigured()) {
    console.error("Missing SOURCE_ARCHIVE_* env");
    process.exit(78);
  }

  const store = sourceStore.createSourceArchiveStore();
  const key = `sources/_smoke/${crypto.randomUUID()}.tar.gz`;
  const bytes = new TextEncoder().encode(`upload-smoke-${Date.now()}`);

  const { url, method, headers } = await store.issueUploadUrl({ key });
  assert(method === "PUT", `expected PUT, got ${method}`);
  console.log("      presigned PUT issued");

  const put = await fetch(url, { method, headers, body: bytes });
  assert(put.ok, `upload PUT failed: ${put.status} ${await put.text()}`);
  console.log("      bytes uploaded");

  const head = await store.head(key);
  assert(head !== null, "head returned null after upload");
  assert(
    head.sizeBytes === bytes.byteLength,
    `size mismatch: head=${head.sizeBytes} sent=${bytes.byteLength}`,
  );
  console.log(`      head verified (${head.sizeBytes} bytes)`);

  await store.delete(key);
  const after = await store.head(key);
  assert(after === null, "object still present after delete");
  console.log("      deleted + cleanup verified");

  console.log("SMOKE OK");
}

main().catch((err) => {
  console.error("SMOKE FAIL:", err instanceof Error ? err.message : err);
  process.exit(1);
});
