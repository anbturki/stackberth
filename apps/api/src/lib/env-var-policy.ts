import { ENV_VAR_VALUE_MAX_BYTES } from "@aliturki/stackberth-common/schemas";
import { BadRequestError } from "./errors";

// Keys we refuse to set at any scope (project / environment / service).
// PATH/HOME exposure breaks the runtime; LD_* allow library injection.
export const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "PATH",
  "HOME",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
]);

export interface EnvVarUpsert {
  key: string;
  value: string;
}

export function validateUpserts(upserts: readonly EnvVarUpsert[]): void {
  for (const u of upserts) {
    if (RESERVED_KEYS.has(u.key.toUpperCase())) {
      throw new BadRequestError(
        `key "${u.key}" is reserved`,
        "env_vars.reserved_key",
      );
    }
    if (Buffer.byteLength(u.value, "utf8") > ENV_VAR_VALUE_MAX_BYTES) {
      throw new BadRequestError(
        `value for "${u.key}" exceeds ${ENV_VAR_VALUE_MAX_BYTES} byte cap`,
        "env_vars.value_too_large",
      );
    }
  }
}

export function enforceDedupe(
  upsertKeys: readonly string[],
  deletes: readonly string[],
): void {
  const seen = new Set<string>();
  for (const k of upsertKeys) {
    if (seen.has(k)) {
      throw new BadRequestError(
        `duplicate key "${k}" in upserts`,
        "env_vars.duplicate_key",
      );
    }
    seen.add(k);
  }
  const seenDeletes = new Set<string>();
  for (const k of deletes) {
    if (seenDeletes.has(k)) {
      throw new BadRequestError(
        `duplicate key "${k}" in deletes`,
        "env_vars.duplicate_key",
      );
    }
    if (seen.has(k)) {
      throw new BadRequestError(
        `key "${k}" appears in both upserts and deletes`,
        "env_vars.upsert_delete_collision",
      );
    }
    seenDeletes.add(k);
  }
}
