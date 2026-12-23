import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { loadSourceArchive } from "./client";
import type { ArchiveHead, SourceArchiveStore, StoredArchive } from "./types";

// Presigned URLs are short-lived: the browser PUTs immediately after
// requesting, and the build Job fetches right after claim. 10 min covers
// a slow upload + clock skew without leaving a long-lived grant.
const UPLOAD_TTL_SECONDS = 600;
const FETCH_TTL_SECONDS = 600;

export function createSourceArchiveStore(): SourceArchiveStore {
  const { client, bucket } = loadSourceArchive();
  return {
    async issueUploadUrl({ key, contentType, expiresSeconds }) {
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
        }),
        { expiresIn: expiresSeconds ?? UPLOAD_TTL_SECONDS },
      );
      const headers: Record<string, string> = {};
      if (contentType) headers["content-type"] = contentType;
      return { url, method: "PUT", headers };
    },

    async issueFetchUrl({ key, expiresSeconds }) {
      return getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: expiresSeconds ?? FETCH_TTL_SECONDS },
      );
    },

    async getBytes(key): Promise<Uint8Array | null> {
      try {
        const res = await client.send(
          new GetObjectCommand({ Bucket: bucket, Key: key }),
        );
        if (!res.Body) return null;
        return await res.Body.transformToByteArray();
      } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
      }
    },

    async head(key): Promise<ArchiveHead | null> {
      try {
        const res = await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: key }),
        );
        return {
          sizeBytes: res.ContentLength ?? 0,
          contentType: res.ContentType ?? null,
        };
      } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
      }
    },

    async list(prefix): Promise<StoredArchive[]> {
      const out: StoredArchive[] = [];
      let token: string | undefined;
      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: token,
          }),
        );
        for (const obj of res.Contents ?? []) {
          if (!obj.Key) continue;
          out.push({
            key: obj.Key,
            sizeBytes: obj.Size ?? 0,
            lastModified: obj.LastModified ?? null,
          });
        }
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return out;
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

function isNotFound(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === "NotFound" || e.$metadata?.httpStatusCode === 404;
}
