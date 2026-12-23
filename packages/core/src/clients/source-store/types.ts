// The hexagonal port for tarball-upload source storage. One S3-compatible
// adapter (archive.ts) satisfies it today; the interface stays
// storage-agnostic so a different backend (MinIO, Hetzner, a future
// github adapter) can drop in without touching callers.

export interface UploadUrlInput {
  key: string;
  contentType?: string;
  expiresSeconds?: number;
}

export interface UploadUrlResult {
  url: string;
  method: "PUT";
  // Headers the client MUST send on the PUT for the signature to match
  // (e.g. content-type when it was signed in). Empty when none are bound.
  headers: Record<string, string>;
}

export interface FetchUrlInput {
  key: string;
  expiresSeconds?: number;
}

export interface ArchiveHead {
  sizeBytes: number;
  contentType: string | null;
}

export interface StoredArchive {
  key: string;
  sizeBytes: number;
  // Absent only when the backend omits it from a listing; the GC sweep
  // treats a null age as "unknown" and leaves the object alone.
  lastModified: Date | null;
}

export interface SourceArchiveStore {
  issueUploadUrl(input: UploadUrlInput): Promise<UploadUrlResult>;
  issueFetchUrl(input: FetchUrlInput): Promise<string>;
  // null when the object does not exist (upload never landed).
  head(key: string): Promise<ArchiveHead | null>;
  // Whole-object read for server-side inspection. null when
  // the object is missing. Callers size-guard via head() first; the adapter
  // reads the full body into memory.
  getBytes(key: string): Promise<Uint8Array | null>;
  // Lists every stored object under a key prefix (paginated internally),
  // for the orphan-archive GC sweep. Callers cross-check the returned keys
  // against owning DB rows before deleting anything.
  list(prefix: string): Promise<StoredArchive[]>;
  delete(key: string): Promise<void>;
}
