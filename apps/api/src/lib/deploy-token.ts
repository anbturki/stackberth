// Per-service deploy token primitives. The plaintext token is shown to
// the user exactly once at creation time and stored as sha256 hex; verifying
// re-hashes the incoming Bearer value and matches the unique hash index.
// Constant-time compare not needed at the lookup layer because the hash
// is the indexed column (an attacker controls only the input, not the
// digest distribution).

import { createHash, randomBytes } from "node:crypto";

// 32 raw bytes -> 43-char base64url string. base64url for env-var safety
// and "Authorization: Bearer ..." header friendliness.
export function generateDeployToken(): { plaintext: string; hash: string } {
  const plaintext = randomBytes(32).toString("base64url");
  const hash = hashDeployToken(plaintext);
  return { plaintext, hash };
}

export function hashDeployToken(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

// Extract Bearer token from an Authorization header. Returns null on any
// malformed input so callers can return a single uniform 401.
export function extractBearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/.exec(header.trim());
  return match?.[1] ?? null;
}
