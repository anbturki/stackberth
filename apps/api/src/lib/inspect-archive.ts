import { DEFAULT_SERVICE_PORT } from "@aliturki/stackberth-common/constants";
import {
  ARCHIVE_JUNK_DS_STORE,
  ARCHIVE_JUNK_MACOSX_DIR,
  DEFAULT_INSPECT_IGNORE_PATTERNS,
  SOURCE_ARCHIVE_FORMAT,
  type SourceArchiveFormat,
} from "@aliturki/stackberth-common/schemas";
import { Gunzip, unzipSync } from "fflate";
import ignore from "ignore";
import { parseExposePort } from "./dockerfile-expose";

// What the source inspector reports back to the configure screen. When no
// Dockerfile is found the paths fall back to the schema defaults so the
// form still renders sensible values the user can correct. `dockerfiles`
// and `directories` are the archive's real options, used to power the
// "Edit" pickers on the configure screen.
export interface ArchiveInspection {
  hasDockerfile: boolean;
  dockerfilePath: string;
  buildContext: string;
  port: number;
  dockerfiles: string[];
  directories: string[];
}

export const DEFAULT_DOCKERFILE_PATH = "Dockerfile";
export const DEFAULT_BUILD_CONTEXT = ".";
export const DEFAULT_PORT = DEFAULT_SERVICE_PORT;

// Bounds on the picker option lists so a pathological archive can't bloat
// the inspect response.
const MAX_DOCKERFILES = 50;
const MAX_DIRECTORIES = 200;

// Decompressed-size ceiling. The upload is capped at 64MB compressed, but a
// zip/gzip bomb inflates to many GB and would OOM the shared API process.
// Cap total inflated bytes; a real source archive stays well under this.
const MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;

const DEFAULTS: ArchiveInspection = {
  hasDockerfile: false,
  dockerfilePath: DEFAULT_DOCKERFILE_PATH,
  buildContext: DEFAULT_BUILD_CONTEXT,
  port: DEFAULT_PORT,
  dockerfiles: [],
  directories: [DEFAULT_BUILD_CONTEXT],
};

const TEXT = new TextDecoder("utf-8");

const IGNORE_FILES = [".dockerignore", ".gitignore"] as const;

// macOS litter dropped before wrapper-root detection: a `__MACOSX/` sibling (or
// a root `.DS_Store`) is an extra top-level entry that hides the single wrapper
// dir from stripCommonRoot, so a `node-express.zip` keeps a stray
// `node-express/` prefix. Broader cross-ecosystem noise (node_modules, .git,
// caches, build output) is filtered afterwards by the `ignore` matcher.
function isLitter(path: string): boolean {
  return (
    path.startsWith(`${ARCHIVE_JUNK_MACOSX_DIR}/`) ||
    path.split("/").pop() === ARCHIVE_JUNK_DS_STORE
  );
}

// gitignore matcher = curated cross-ecosystem defaults + any .dockerignore /
// .gitignore the tenant shipped at the (post-strip) project root, so detection
// skips the same files the build would. `prefix` maps a root-relative
// ignore-file name back to its raw archive key.
function buildIgnore(
  files: Map<string, Uint8Array>,
  prefix: string,
  rest: string[],
): ReturnType<typeof ignore> {
  const ig = ignore().add([...DEFAULT_INSPECT_IGNORE_PATTERNS]);
  for (const name of IGNORE_FILES) {
    if (!rest.includes(name)) continue;
    const raw = files.get(prefix ? `${prefix}${name}` : name);
    if (raw) ig.add(TEXT.decode(raw));
  }
  return ig;
}

// GitHub/`git archive` zips and many tarballs nest everything under a
// single top-level directory (repo-main/...). Strip it so detected paths
// are relative to the project root the build context expects.
function stripCommonRoot(paths: string[]): { prefix: string; rest: string[] } {
  const first = paths[0];
  if (!first) return { prefix: "", rest: paths };
  const root = first.split("/")[0];
  // Only a real wrapper directory: every entry nested under `root/`. A
  // top-level file whose name equals `root` (e.g. a root "Dockerfile")
  // must not be mistaken for a wrapper dir and stripped away.
  if (!root || !paths.every((p) => p.startsWith(`${root}/`))) {
    return { prefix: "", rest: paths };
  }
  return {
    prefix: `${root}/`,
    rest: paths.map((p) => p.slice(root.length + 1)).filter(Boolean),
  };
}

// All Dockerfiles in the tree, shallowest first (root before nested) with a
// lexicographic tie-break so the first is the deterministic default pick.
function collectDockerfiles(paths: string[]): string[] {
  return paths
    .filter((p) => p.split("/").pop() === "Dockerfile")
    .sort((a, b) => {
      const depth = a.split("/").length - b.split("/").length;
      return depth !== 0 ? depth : a.localeCompare(b);
    })
    .slice(0, MAX_DOCKERFILES);
}

// Every directory in the tree (plus "." root), for the build-context
// picker. Root sorts first, then alphabetical.
function collectDirectories(paths: string[]): string[] {
  const dirs = new Set<string>([DEFAULT_BUILD_CONTEXT]);
  for (const p of paths) {
    const segs = p.split("/");
    segs.pop();
    let acc = "";
    for (const s of segs) {
      acc = acc ? `${acc}/${s}` : s;
      dirs.add(acc);
    }
  }
  return [...dirs]
    .sort((a, b) => {
      if (a === DEFAULT_BUILD_CONTEXT) return -1;
      if (b === DEFAULT_BUILD_CONTEXT) return 1;
      return a.localeCompare(b);
    })
    .slice(0, MAX_DIRECTORIES);
}

function buildResult(files: Map<string, Uint8Array>): ArchiveInspection {
  const deLittered = [...files.keys()].filter((p) => !isLitter(p));
  const { prefix, rest } = stripCommonRoot(deLittered);
  const ig = buildIgnore(files, prefix, rest);
  const real = rest.filter((p) => !ig.ignores(p));
  const dockerfiles = collectDockerfiles(real);
  const directories = collectDirectories(real);
  const chosen = dockerfiles[0];
  if (!chosen) return { ...DEFAULTS, directories };
  const raw = files.get(prefix ? `${prefix}${chosen}` : chosen);
  const port = raw ? parseExposePort(TEXT.decode(raw)) : null;
  const dir = chosen.includes("/")
    ? chosen.slice(0, chosen.lastIndexOf("/"))
    : "";
  return {
    hasDockerfile: true,
    dockerfilePath: chosen,
    buildContext: dir || DEFAULT_BUILD_CONTEXT,
    port: port ?? DEFAULT_PORT,
    dockerfiles,
    directories,
  };
}

function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  let remaining = MAX_DECOMPRESSED_BYTES;
  const entries = unzipSync(bytes, {
    filter: (file) => {
      remaining -= file.originalSize;
      if (remaining < 0)
        throw new Error("archive exceeds decompressed ceiling");
      return true;
    },
  });
  for (const [path, data] of Object.entries(entries)) {
    if (path.endsWith("/")) continue;
    out.set(path, data);
  }
  return out;
}

// Inflate a gzip stream with a hard ceiling on output bytes. fflate's sync
// Gunzip invokes ondata synchronously during push(), so throwing there aborts
// before a bomb can fully inflate.
function gunzipCapped(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const gz = new Gunzip((chunk) => {
    total += chunk.length;
    if (total > MAX_DECOMPRESSED_BYTES) {
      throw new Error("archive exceeds decompressed ceiling");
    }
    chunks.push(chunk);
  });
  gz.push(bytes, true);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// tar headers are 512-byte records: name[100], size (octal) at 124[12],
// typeflag at 156, ustar prefix at 345[155]. Regular files are typeflag
// '0' or NUL. Two zero blocks end the stream.
function readTar(tarBytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const field = (off: number, base: number, len: number) => {
    let s = "";
    for (let i = 0; i < len; i++) {
      const c = tarBytes[base + off + i];
      if (c === undefined || c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  let pos = 0;
  while (pos + 512 <= tarBytes.length) {
    const name = field(0, pos, 100);
    if (name === "") break;
    const sizeStr = field(124, pos, 12).trim();
    const size = sizeStr ? Number.parseInt(sizeStr, 8) : 0;
    const typeflag = String.fromCharCode(tarBytes[pos + 156] || 0);
    const prefix = field(345, pos, 155);
    const full = prefix ? `${prefix}/${name}` : name;
    const dataStart = pos + 512;
    if ((typeflag === "0" || typeflag === "\0") && size > 0) {
      out.set(full, tarBytes.slice(dataStart, dataStart + size));
    }
    pos = dataStart + Math.ceil(size / 512) * 512;
  }
  return out;
}

// Pure: archive bytes + format -> detection. Any parse failure degrades to
// DEFAULTS (hasDockerfile=false) so the configure screen never errors on a
// malformed upload - the user just sees "no Dockerfile detected".
export function inspectArchive(
  bytes: Uint8Array,
  format: SourceArchiveFormat,
): ArchiveInspection {
  try {
    const files =
      format === SOURCE_ARCHIVE_FORMAT.ZIP
        ? readZip(bytes)
        : readTar(gunzipCapped(bytes));
    return buildResult(files);
  } catch {
    return DEFAULTS;
  }
}
