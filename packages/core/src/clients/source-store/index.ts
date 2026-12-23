// S3-compatible source-archive store for tarball upload builds.
// Default backend is Cloudflare R2; the same adapter serves any
// S3-compatible store via endpoint config. See clients/source-store/types.ts
// for the port.

export { createSourceArchiveStore } from "./archive";
export {
  isSourceArchiveConfigured,
  type ResolvedSourceArchive,
  SourceArchiveMisconfiguredError,
} from "./client";
export type {
  ArchiveHead,
  FetchUrlInput,
  SourceArchiveStore,
  StoredArchive,
  UploadUrlInput,
  UploadUrlResult,
} from "./types";
