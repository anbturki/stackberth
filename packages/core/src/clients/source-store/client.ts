import { pickConfig } from "@aliturki/stackberth-common/config";
import { S3Client } from "@aws-sdk/client-s3";

const config = pickConfig([
  "SOURCE_ARCHIVE_ENDPOINT",
  "SOURCE_ARCHIVE_BUCKET",
  "SOURCE_ARCHIVE_ACCESS_KEY_ID",
  "SOURCE_ARCHIVE_SECRET_ACCESS_KEY",
  "SOURCE_ARCHIVE_REGION",
  "SOURCE_ARCHIVE_MAX_BYTES",
]);

// Thrown when the source-archive store env is not fully set. The service
// layer checks isSourceArchiveConfigured() first and surfaces an
// operator-facing "not configured" error; this is the defense-in-depth
// guard for any path that loads the client without checking. Missing var
// names stay in logs, never in tenant-facing errors.
export class SourceArchiveMisconfiguredError extends Error {
  constructor() {
    super("source-archive store not configured (SOURCE_ARCHIVE_* env unset)");
    this.name = "SourceArchiveMisconfiguredError";
  }
}

export interface ResolvedSourceArchive {
  client: S3Client;
  bucket: string;
  maxBytes: number;
}

export function isSourceArchiveConfigured(): boolean {
  return Boolean(
    config.SOURCE_ARCHIVE_ENDPOINT &&
      config.SOURCE_ARCHIVE_BUCKET &&
      config.SOURCE_ARCHIVE_ACCESS_KEY_ID &&
      config.SOURCE_ARCHIVE_SECRET_ACCESS_KEY,
  );
}

let cached: ResolvedSourceArchive | null = null;

// R2 wants region "auto" + the account endpoint + virtual-hosted style
// (no forcePathStyle) - verified against
// https://developers.cloudflare.com/r2/api/s3/presigned-urls/. The same
// S3Client serves MinIO/Hetzner by pointing the endpoint elsewhere; if a
// path-style backend is ever added, set forcePathStyle from config then.
export function loadSourceArchive(): ResolvedSourceArchive {
  if (cached) return cached;
  const endpoint = config.SOURCE_ARCHIVE_ENDPOINT;
  const bucket = config.SOURCE_ARCHIVE_BUCKET;
  const accessKeyId = config.SOURCE_ARCHIVE_ACCESS_KEY_ID;
  const secretAccessKey = config.SOURCE_ARCHIVE_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new SourceArchiveMisconfiguredError();
  }
  // WHEN_REQUIRED disables the SDK's default flexible-checksum (CRC32). The
  // default bakes a checksum of the *signing-time* (empty) body into presigned
  // PUT URLs as x-amz-checksum-crc32; the browser then PUTs the real bytes and
  // R2 rejects the mismatch. PutObject doesn't require a checksum, so opting out
  // is safe and the only way presigned browser PUTs work against R2.
  const client = new S3Client({
    region: config.SOURCE_ARCHIVE_REGION,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  cached = { client, bucket, maxBytes: config.SOURCE_ARCHIVE_MAX_BYTES };
  return cached;
}
