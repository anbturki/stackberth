// Drizzle wraps postgres-js's PostgresError in DrizzleQueryError; the
// original PostgresError lives on `.cause`. Walk the chain (depth=3) so
// any future re-wrap still resolves.
const PG_UNIQUE_VIOLATION = "23505";

// Omit constraintName to match any unique violation - callers that race a
// single known index name it, callers that just need "someone else won" don't.
export function isUniqueViolation(
  err: unknown,
  constraintName?: string,
): boolean {
  let cur: unknown = err;
  for (let depth = 0; depth < 3 && cur != null; depth++) {
    const e = cur as {
      code?: string;
      constraint_name?: string;
      cause?: unknown;
    };
    if (
      e.code === PG_UNIQUE_VIOLATION &&
      (!constraintName || e.constraint_name === constraintName)
    ) {
      return true;
    }
    cur = e.cause;
  }
  return false;
}
