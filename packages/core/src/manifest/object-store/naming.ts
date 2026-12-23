const R2_BUCKET_NAME_MAX = 63;

// Globally unique within a CF R2 account; the `stackberth-` prefix keeps
// tenant buckets distinct from platform buckets.
export function defaultBucketName(
  orgSlug: string,
  projectSlug: string,
  serviceSlug: string,
): string {
  const name = `stackberth-${orgSlug}-${projectSlug}-${serviceSlug}`;
  if (name.length > R2_BUCKET_NAME_MAX) {
    throw new Error(
      `Default bucket name "${name}" is ${name.length} chars; cap is ${R2_BUCKET_NAME_MAX}. Pass spec.bucketName to override.`,
    );
  }
  return name;
}
