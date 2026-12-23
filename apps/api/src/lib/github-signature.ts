// HMAC-SHA256 verification for GitHub webhook deliveries.
//
// GitHub signs the raw request body with the App's webhook secret and ships
// the result in `X-Hub-Signature-256: sha256=<hex>`. The body must be hashed
// BEFORE any JSON parsing - whitespace and key-order differences break the
// hash. The receiver uses `parse: "text"` on the route so the body lands as
// the exact UTF-8 string GitHub sent.
//
// https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries

import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";

export function verifyGithubSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string,
): boolean {
  if (!signatureHeader?.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }
  // Buffer.from(str, "hex") never throws; it silently drops invalid
  // characters, producing a short or zero-length buffer. The length-
  // mismatch guard below rejects malformed signatures.
  const provided = Buffer.from(
    signatureHeader.slice(SIGNATURE_PREFIX.length),
    "hex",
  );
  const computed = createHmac("sha256", secret).update(rawBody).digest();
  if (provided.length !== computed.length) return false;
  return timingSafeEqual(provided, computed);
}
