// Generic slug derivation. NFKD-normalises accents, lowercases, collapses
// runs of non-[a-z0-9] into hyphens, strips edge hyphens, caps length.
// Output is empty-safe via the fallback.
export function slugify(text: string, fallback: string, maxLen = 32): string {
  const cleaned = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
  return cleaned || fallback;
}

// Append `-2`, `-3`, ... to a base slug while keeping total length <= maxLen.
// Used by the server retry loop when the base slug collides.
export function slugWithSuffix(base: string, n: number, maxLen = 32): string {
  const suffix = `-${n}`;
  const baseRoom = maxLen - suffix.length;
  return `${base.slice(0, baseRoom).replace(/-+$/g, "")}${suffix}`;
}
