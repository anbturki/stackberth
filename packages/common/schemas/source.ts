import { z } from "zod";

// How a build gets its source tree.
//   git    - clone repoFullName@commitSha (GitHub App path).
//   upload - fetch a tenant-uploaded archive from object storage.
export const SOURCE_KIND = {
  GIT: "git",
  UPLOAD: "upload",
} as const;
export const sourceKindSchema = z.enum([SOURCE_KIND.GIT, SOURCE_KIND.UPLOAD]);
export type SourceKind = z.infer<typeof sourceKindSchema>;

// Archive formats accepted for upload builds. Extension drives the
// extract command in the fetch-source initContainer (tar vs unzip).
export const SOURCE_ARCHIVE_FORMAT = {
  TAR_GZ: "tar.gz",
  ZIP: "zip",
} as const;
export const sourceArchiveFormatSchema = z.enum([
  SOURCE_ARCHIVE_FORMAT.TAR_GZ,
  SOURCE_ARCHIVE_FORMAT.ZIP,
]);
export type SourceArchiveFormat = z.infer<typeof sourceArchiveFormatSchema>;

// Map an upload filename to an accepted archive format, or null if the
// extension isn't supported. Used by both the wizard (client-side reject)
// and the upload endpoint (server-side reject). Pure + isomorphic.
export function archiveFormatFromFileName(
  name: string,
): SourceArchiveFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
    return SOURCE_ARCHIVE_FORMAT.TAR_GZ;
  }
  if (lower.endsWith(".zip")) return SOURCE_ARCHIVE_FORMAT.ZIP;
  return null;
}

// Canonical object-key extension for a format (normalises .tgz -> tar.gz).
export function archiveExtension(format: SourceArchiveFormat): string {
  return format === SOURCE_ARCHIVE_FORMAT.TAR_GZ ? "tar.gz" : "zip";
}

// Archiver litter that must be ignored before detecting a project's wrapper
// directory: macOS "Compress" adds a `__MACOSX/` resource-fork tree and
// `.DS_Store` files. Single source of truth shared by the upload inspector
// (inspect-archive) and the in-cluster fetch-source step (k8s jobs) so
// detection and the actual build agree on what the project root is.
export const ARCHIVE_JUNK_MACOSX_DIR = "__MACOSX";
export const ARCHIVE_JUNK_DS_STORE = ".DS_Store";

// Hard-deleted from an upload by the in-cluster fetch-source step before the
// build runs (clients/k8s/jobs.ts). Kept deliberately narrow: only dirs that
// are always regenerated (package installs) or pure VCS metadata, so deleting
// them can never drop something a Dockerfile `COPY`s. Broader build-output
// dirs (dist, target, ...) are NOT deleted - a multi-stage build may ship
// prebuilt artifacts - and `.dockerignore` (honored natively by BuildKit)
// already trims the context for tenants who ship one.
export const ARCHIVE_IGNORED_DIRS = ["node_modules", ".git"] as const;

// Cross-ecosystem build noise the upload inspector (inspect-archive) feeds to
// the `ignore` matcher so Dockerfile/build-context detection and the configure
// screen's pickers skip dependency, VCS, cache, and build-output directories
// from every common stack. Curated from the well-known github/gitignore
// templates (Node, Python, Go, Rust, Java, .NET, Next.js/Nuxt/SvelteKit, ...).
// Cosmetic only: the inspector never deletes - it just avoids suggesting these
// as the project root or the Dockerfile location. The matcher also loads any
// `.dockerignore`/`.gitignore` the tenant ships, and gitignore order lets them
// re-include a default with `!pattern`. Only directory patterns meaningfully
// affect detection (we collect directories + files named "Dockerfile"), so the
// set is directory-focused rather than a full file-glob ignore file.
export const DEFAULT_INSPECT_IGNORE_PATTERNS = [
  ".git",
  ".hg",
  ".svn",
  ".idea",
  ".vscode",
  "node_modules",
  "bower_components",
  ".yarn",
  ".npm",
  ".pnpm-store",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".astro",
  ".docusaurus",
  ".output",
  ".vercel",
  ".netlify",
  ".cache",
  ".parcel-cache",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv",
  ".tox",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  ".eggs",
  "target",
  ".gradle",
  "obj",
  "vendor/bundle",
  "_build",
  "deps",
  "dist",
  "build",
  "out",
  "coverage",
  ".nyc_output",
  ".terraform",
] as const;

// Source browser (app -> Source tab). Product vocabulary: a node is a file
// or a dir, never git's "blob"/"tree" - the tenant never sees git nouns.
export const SOURCE_NODE_KIND = {
  FILE: "file",
  DIR: "dir",
} as const;
export const sourceNodeKindSchema = z.enum([
  SOURCE_NODE_KIND.FILE,
  SOURCE_NODE_KIND.DIR,
]);
export type SourceNodeKind = z.infer<typeof sourceNodeKindSchema>;

export const sourceNodeSchema = z.object({
  path: z.string(),
  kind: sourceNodeKindSchema,
});
export type SourceNode = z.infer<typeof sourceNodeSchema>;

export const sourceTreeSchema = z.object({
  ref: z.string(),
  nodes: z.array(sourceNodeSchema),
  // GitHub caps a recursive tree (~100k entries / ~7MB); the UI warns
  // instead of silently showing a partial repo.
  truncated: z.boolean(),
});
export type SourceTree = z.infer<typeof sourceTreeSchema>;

// Why a file's text was withheld. null text + null reason is impossible:
// one of them is always set.
export const SOURCE_FILE_SKIP_REASON = {
  BINARY: "binary",
  TOO_LARGE: "too-large",
} as const;
export const sourceFileSkipReasonSchema = z.enum([
  SOURCE_FILE_SKIP_REASON.BINARY,
  SOURCE_FILE_SKIP_REASON.TOO_LARGE,
]);
export type SourceFileSkipReason = z.infer<typeof sourceFileSkipReasonSchema>;

// Above this the viewer refuses to render and the API skips the decode.
// Well under the contents API's 1MB inline cap.
export const SOURCE_FILE_MAX_BYTES = 512_000;

export const sourceFileSchema = z.object({
  path: z.string(),
  ref: z.string(),
  size: z.number().int().min(0),
  text: z.string().nullable(),
  skipped: sourceFileSkipReasonSchema.nullable(),
});
export type SourceFile = z.infer<typeof sourceFileSchema>;

export const sourceUploadRequestSchema = z.object({
  fileName: z.string().min(1).max(255),
});
export type SourceUploadRequest = z.infer<typeof sourceUploadRequestSchema>;

export const sourceUploadConfirmSchema = z.object({
  key: z.string().min(1).max(512),
});
export type SourceUploadConfirm = z.infer<typeof sourceUploadConfirmSchema>;

// POST /api/source-uploads/inspect body. Same key the confirm step
// returned; the server reads the archive and reports what it found.
export const sourceInspectRequestSchema = z.object({
  key: z.string().min(1).max(512),
});
export type SourceInspectRequest = z.infer<typeof sourceInspectRequestSchema>;

// What the inspector found in an uploaded archive. Drives the
// configure screen's auto-filled build values. Paths fall back to the
// service defaults when no Dockerfile is present so the form stays usable.
export const sourceInspectResultSchema = z.object({
  hasDockerfile: z.boolean(),
  dockerfilePath: z.string(),
  buildContext: z.string(),
  port: z.number().int().min(1).max(65535),
  // The archive's real options, powering the configure screen's "Edit"
  // pickers: every Dockerfile found, and every directory (incl ".").
  dockerfiles: z.array(z.string()),
  directories: z.array(z.string()),
});
export type SourceInspectResult = z.infer<typeof sourceInspectResultSchema>;
