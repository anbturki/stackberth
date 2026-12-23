import {
  type OrgId,
  SOURCE_FILE_MAX_BYTES,
  SOURCE_FILE_SKIP_REASON,
  SOURCE_NODE_KIND,
  type SourceFile,
  type SourceTree,
} from "@aliturki/stackberth-common/schemas";
import { github } from "@aliturki/stackberth-core/clients";
import type { ServiceRow } from "@aliturki/stackberth-db";
import { BadRequestError, NotFoundError } from "../lib/errors";
import { serviceService } from "./service.service";

type GitService = ServiceRow & {
  repoFullName: string;
  installationId: number;
};

// A NUL byte in the first block is the same heuristic git itself uses to
// call a blob binary.
const BINARY_SNIFF_BYTES = 8_000;

function isBinary(bytes: Buffer): boolean {
  return bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

function isNotFound(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === "object" &&
    "status" in err &&
    err.status === 404
  );
}

function splitRepo(fullName: string): { owner: string; repo: string } {
  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) {
    throw new BadRequestError(`Malformed repository name: ${fullName}`);
  }
  return { owner, repo };
}

async function requireGitService(
  orgId: OrgId,
  serviceId: string,
): Promise<GitService> {
  const row = await serviceService.getById(orgId, serviceId);
  if (!row.repoFullName || !row.installationId) {
    throw new BadRequestError("This app has no repository connected");
  }
  return row as GitService;
}

export const serviceSourceService = {
  async tree(
    orgId: OrgId,
    serviceId: string,
    ref?: string,
  ): Promise<SourceTree> {
    const svc = await requireGitService(orgId, serviceId);
    const { owner, repo } = splitRepo(svc.repoFullName);
    const at = ref ?? svc.defaultBranch;
    const tree = await github.listRepoTree(svc.installationId, owner, repo, at);
    return {
      ref: at,
      truncated: tree.truncated,
      nodes: tree.entries.map((e) => ({
        path: e.path,
        kind: e.type === "tree" ? SOURCE_NODE_KIND.DIR : SOURCE_NODE_KIND.FILE,
      })),
    };
  },

  async file(
    orgId: OrgId,
    serviceId: string,
    path: string,
    ref?: string,
  ): Promise<SourceFile> {
    const svc = await requireGitService(orgId, serviceId);
    const { owner, repo } = splitRepo(svc.repoFullName);
    const at = ref ?? svc.defaultBranch;
    const blob = await github
      .getRepoBlob(svc.installationId, owner, repo, path, at)
      .catch((err: unknown) => {
        if (isNotFound(err)) throw new NotFoundError(`Source path ${path}`);
        throw err;
      });
    if (blob.size > SOURCE_FILE_MAX_BYTES || !blob.base64) {
      return {
        path,
        ref: at,
        size: blob.size,
        text: null,
        skipped: SOURCE_FILE_SKIP_REASON.TOO_LARGE,
      };
    }
    const bytes = Buffer.from(blob.base64, "base64");
    if (isBinary(bytes)) {
      return {
        path: blob.path,
        ref: at,
        size: blob.size,
        text: null,
        skipped: SOURCE_FILE_SKIP_REASON.BINARY,
      };
    }
    return {
      path: blob.path,
      ref: at,
      size: blob.size,
      text: bytes.toString("utf8"),
      skipped: null,
    };
  },
};
