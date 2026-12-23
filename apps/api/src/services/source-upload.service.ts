import { config } from "@aliturki/stackberth-common/config";
import {
  archiveExtension,
  archiveFormatFromFileName,
  type SourceInspectResult,
} from "@aliturki/stackberth-common/schemas";
import { sourceStore } from "@aliturki/stackberth-core/clients";
import { BadRequestError, InternalError, NotFoundError } from "../lib/errors";
import {
  DEFAULT_BUILD_CONTEXT,
  DEFAULT_DOCKERFILE_PATH,
  DEFAULT_PORT,
  inspectArchive,
} from "../lib/inspect-archive";

// Inspection reads the whole archive into memory. Archives above this cap
// skip the deep parse and fall back to defaults rather than risk the API
// process - the user can still set the Dockerfile path by hand. Generous
// vs. typical source zips; well under SOURCE_ARCHIVE_MAX_BYTES.
const INSPECT_MAX_BYTES = 64 * 1024 * 1024;

// sources/<orgId>/<uploadId>.<ext> - the app does not exist yet at upload
// time (upload precedes create-app), so the key is scoped to the org.
const KEY_PREFIX = "sources";

function keyPrefixForOrg(orgId: string): string {
  return `${KEY_PREFIX}/${orgId}/`;
}

function ensureConfigured(): void {
  if (sourceStore.isSourceArchiveConfigured()) return;
  console.error(
    "[source-upload] SOURCE_ARCHIVE_* unset; cannot issue upload URLs",
  );
  throw new InternalError(
    "Source uploads are not configured. Contact the platform admin.",
    "source_upload.unconfigured",
  );
}

export const sourceUploadService = {
  // Issues a presigned PUT for a fresh archive key. Content-type is NOT
  // bound into the signature: browsers send inconsistent types for
  // tarballs (x-gzip/octet-stream) and a mismatch would 403 the upload.
  // The format is validated from the filename here and the size is
  // verified post-upload via confirm().
  async requestUpload(orgId: string, fileName: string) {
    ensureConfigured();
    const format = archiveFormatFromFileName(fileName);
    if (!format) {
      throw new BadRequestError(
        "Unsupported archive format. Upload a .tar.gz or .zip.",
        "source_upload.bad_format",
      );
    }
    const uploadId = crypto.randomUUID();
    const key = `${keyPrefixForOrg(orgId)}${uploadId}.${archiveExtension(format)}`;
    const store = sourceStore.createSourceArchiveStore();
    const { url, method, headers } = await store.issueUploadUrl({ key });
    return {
      uploadId,
      key,
      url,
      method,
      headers,
      maxBytes: config.SOURCE_ARCHIVE_MAX_BYTES,
    };
  },

  // Verifies the object landed and is within size. Enforces that the key
  // belongs to the calling org so one tenant can't confirm another's
  // upload. Returns the verified reference the create-app submit carries.
  async confirmUpload(orgId: string, key: string) {
    ensureConfigured();
    if (!key.startsWith(keyPrefixForOrg(orgId))) {
      throw new BadRequestError(
        "Upload key does not belong to this organization.",
        "source_upload.key_mismatch",
      );
    }
    const store = sourceStore.createSourceArchiveStore();
    const head = await store.head(key);
    if (!head) {
      throw new NotFoundError("Upload");
    }
    if (head.sizeBytes === 0) {
      throw new BadRequestError(
        "Uploaded archive is empty.",
        "source_upload.empty",
      );
    }
    if (head.sizeBytes > config.SOURCE_ARCHIVE_MAX_BYTES) {
      await store.delete(key);
      throw new BadRequestError(
        "Uploaded archive exceeds the maximum size.",
        "source_upload.too_large",
      );
    }
    return { key, sizeBytes: head.sizeBytes, contentType: head.contentType };
  },

  // Reads a confirmed archive and reports what the build will use:
  // whether a Dockerfile exists, its path + context, and the EXPOSE port.
  // Detection failures (missing Dockerfile, too large, unreadable) are
  // not errors - they degrade to defaults so the configure screen renders.
  async inspect(orgId: string, key: string): Promise<SourceInspectResult> {
    ensureConfigured();
    if (!key.startsWith(keyPrefixForOrg(orgId))) {
      throw new BadRequestError(
        "Upload key does not belong to this organization.",
        "source_upload.key_mismatch",
      );
    }
    const format = archiveFormatFromFileName(key);
    const fallback: SourceInspectResult = {
      hasDockerfile: false,
      dockerfilePath: DEFAULT_DOCKERFILE_PATH,
      buildContext: DEFAULT_BUILD_CONTEXT,
      port: DEFAULT_PORT,
      dockerfiles: [],
      directories: [DEFAULT_BUILD_CONTEXT],
    };
    if (!format) return fallback;

    const store = sourceStore.createSourceArchiveStore();
    const head = await store.head(key);
    if (!head) throw new NotFoundError("Upload");
    if (head.sizeBytes > INSPECT_MAX_BYTES) return fallback;

    const bytes = await store.getBytes(key);
    if (!bytes) throw new NotFoundError("Upload");
    return inspectArchive(bytes, format);
  },
};
