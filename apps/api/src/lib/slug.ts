import { slugWithSuffix } from "@aliturki/stackberth-common/utils/slugify";
import { isUniqueViolation } from "./db-errors";

const DEFAULT_MAX_ATTEMPTS = 50;
const DEFAULT_MAX_LEN = 32;

interface BaseOptions {
  base: string;
  reserved?: Set<string>;
  maxAttempts?: number;
  maxLen?: number;
}

// Insert-retry pattern: `tryCreate` runs the insert; if it throws a
// unique-constraint violation on `slugConstraint`, we advance to the
// next candidate. Anything else propagates.
//
// Use this when the slug has a partial-unique index (e.g. soft-delete
// scoped). The retry loop is the canonical way to derive a slug here -
// avoid pre-checking with a SELECT, which races with concurrent inserts.
export async function createWithUniqueSlug<T>(
  options: BaseOptions & {
    slugConstraint: string;
    tryCreate: (candidate: string) => Promise<T>;
  },
): Promise<T> {
  const {
    base,
    slugConstraint,
    tryCreate,
    reserved,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    maxLen = DEFAULT_MAX_LEN,
  } = options;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate =
      attempt === 0 ? base : slugWithSuffix(base, attempt + 1, maxLen);
    if (reserved?.has(candidate)) continue;
    try {
      return await tryCreate(candidate);
    } catch (err) {
      if (!isUniqueViolation(err, slugConstraint)) throw err;
      lastErr = err;
    }
  }
  throw new Error(
    `slug retry exhausted for base "${base}" - last error: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`,
  );
}
