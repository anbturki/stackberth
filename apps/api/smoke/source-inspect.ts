// Smoke for the archive inspector (inspect-archive.ts). Pins the
// zip + tar.gz walkers, EXPOSE port parsing, shallowest-Dockerfile pick,
// common-root stripping, cross-ecosystem ignore filtering (via the `ignore`
// matcher: curated defaults + the tenant's own .dockerignore), and graceful
// "no Dockerfile" fallback. Pure (no network/DB), so it always runs (no env
// gate).

import { SOURCE_ARCHIVE_FORMAT } from "@aliturki/stackberth-common/schemas";
import { gzipSync, strToU8, zipSync } from "fflate";
import { DEFAULT_PORT, inspectArchive } from "../src/lib/inspect-archive";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

function zip(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, body] of Object.entries(files)) {
    entries[path] = strToU8(body);
  }
  return zipSync(entries);
}

// Minimal tar writer: 512-byte header (name, octal size, regular-file
// typeflag) + padded content, ending in two zero blocks. Enough to
// exercise readTar; no checksum/magic since the reader ignores them.
function tar(files: Record<string, string>): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const [name, body] of Object.entries(files)) {
    const data = strToU8(body);
    const pad = (512 - (data.length % 512)) % 512;
    const block = new Uint8Array(512 + data.length + pad);
    for (let i = 0; i < name.length; i++) block[i] = name.charCodeAt(i);
    const oct = data.length.toString(8).padStart(11, "0");
    for (let i = 0; i < oct.length; i++) block[124 + i] = oct.charCodeAt(i);
    block[156] = "0".charCodeAt(0);
    block.set(data, 512);
    blocks.push(block);
  }
  blocks.push(new Uint8Array(1024));
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of blocks) {
    out.set(b, off);
    off += b.length;
  }
  return out;
}

const ZIP = SOURCE_ARCHIVE_FORMAT.ZIP;
const TGZ = SOURCE_ARCHIVE_FORMAT.TAR_GZ;

function main() {
  console.log("[1] zip: root Dockerfile + EXPOSE ...");
  const r1 = inspectArchive(
    zip({
      Dockerfile: 'FROM node:20\nEXPOSE 8080\nCMD ["node"]\n',
      "src/index.js": "console.log(1)",
    }),
    ZIP,
  );
  assert(r1.hasDockerfile, "should detect root Dockerfile");
  assert(r1.dockerfilePath === "Dockerfile", `path ${r1.dockerfilePath}`);
  assert(r1.buildContext === ".", `context ${r1.buildContext}`);
  assert(r1.port === 8080, `port ${r1.port}`);

  console.log("[2] tar.gz with wrapper dir gets stripped, EXPOSE n/proto ...");
  const r2 = inspectArchive(
    gzipSync(
      tar({
        "app-main/Dockerfile": "FROM golang\nEXPOSE 5000/tcp\n",
        "app-main/main.go": "package main",
      }),
    ),
    TGZ,
  );
  assert(r2.hasDockerfile, "should detect Dockerfile under wrapper dir");
  assert(r2.dockerfilePath === "Dockerfile", `path ${r2.dockerfilePath}`);
  assert(r2.buildContext === ".", `context ${r2.buildContext}`);
  assert(r2.port === 5000, `port ${r2.port}`);

  console.log("[2b] macOS __MACOSX sibling does not defeat wrapper strip ...");
  const r2b = inspectArchive(
    zip({
      "node-express/Dockerfile": "FROM node\nEXPOSE 8080\n",
      "node-express/package.json": "{}",
      "node-express/src/index.js": "x",
      "__MACOSX/node-express/._Dockerfile": "junk",
      ".DS_Store": "junk",
    }),
    ZIP,
  );
  assert(r2b.dockerfilePath === "Dockerfile", `path ${r2b.dockerfilePath}`);
  assert(r2b.buildContext === ".", `context ${r2b.buildContext}`);
  assert(r2b.port === 8080, `port ${r2b.port}`);
  assert(
    r2b.directories.includes(".") && r2b.directories.includes("src"),
    `dirs ${r2b.directories.join(",")}`,
  );
  assert(
    r2b.dockerfiles.length === 1 && r2b.dockerfiles[0] === "Dockerfile",
    `dockerfiles ${r2b.dockerfiles.join(",")}`,
  );

  console.log("[2c] node_modules / .git are ignored, not detected ...");
  const r2c = inspectArchive(
    zip({
      Dockerfile: "FROM node\nEXPOSE 8080\n",
      "src/index.js": "x",
      "node_modules/.bin/foo": "x",
      "node_modules/express/Dockerfile": "FROM scratch\nEXPOSE 1\n",
      "packages/api/node_modules/dep/index.js": "x",
      ".git/config": "x",
    }),
    ZIP,
  );
  assert(r2c.dockerfilePath === "Dockerfile", `path ${r2c.dockerfilePath}`);
  assert(r2c.buildContext === ".", `context ${r2c.buildContext}`);
  assert(r2c.port === 8080, `port ${r2c.port}`);
  assert(
    r2c.dockerfiles.length === 1 && r2c.dockerfiles[0] === "Dockerfile",
    `dockerfiles ${r2c.dockerfiles.join(",")}`,
  );
  assert(
    !r2c.directories.some((d) => d.includes("node_modules")),
    `no node_modules dirs, got ${r2c.directories.join(",")}`,
  );
  assert(
    !r2c.directories.some((d) => d.includes(".git")),
    `no .git dirs, got ${r2c.directories.join(",")}`,
  );

  console.log("[2d] cross-ecosystem noise + tenant .dockerignore ignored ...");
  const r2d = inspectArchive(
    zip({
      Dockerfile: "FROM python\nEXPOSE 8000\n",
      "app/main.py": "x",
      "__pycache__/main.cpython-311.pyc": "x",
      ".venv/bin/python": "x",
      "target/release/bin": "x",
      ".next/cache/x": "x",
      "secret/keys.txt": "x",
      ".dockerignore": "secret\n",
    }),
    ZIP,
  );
  assert(r2d.dockerfilePath === "Dockerfile", `path ${r2d.dockerfilePath}`);
  assert(r2d.port === 8000, `port ${r2d.port}`);
  for (const noise of ["__pycache__", ".venv", "target", ".next", "secret"]) {
    assert(
      !r2d.directories.some((d) => d === noise || d.startsWith(`${noise}/`)),
      `${noise} should be ignored, dirs: ${r2d.directories.join(",")}`,
    );
  }
  assert(
    r2d.directories.includes("app"),
    `app kept, dirs: ${r2d.directories.join(",")}`,
  );

  console.log("[3] nested-only Dockerfile keeps its dir as context ...");
  const r3 = inspectArchive(
    zip({ "api/Dockerfile": "FROM python", "web/index.html": "<html>" }),
    ZIP,
  );
  assert(r3.dockerfilePath === "api/Dockerfile", `path ${r3.dockerfilePath}`);
  assert(r3.buildContext === "api", `context ${r3.buildContext}`);
  assert(r3.port === DEFAULT_PORT, `default port ${r3.port}`);

  console.log("[4] shallowest Dockerfile wins over a nested one ...");
  const r4 = inspectArchive(
    zip({
      Dockerfile: "FROM x\nEXPOSE 9000",
      "sub/Dockerfile": "FROM y\nEXPOSE 1",
    }),
    ZIP,
  );
  assert(r4.dockerfilePath === "Dockerfile", `path ${r4.dockerfilePath}`);
  assert(r4.port === 9000, `port ${r4.port}`);
  assert(
    r4.dockerfiles.join(",") === "Dockerfile,sub/Dockerfile",
    `dockerfiles ${r4.dockerfiles.join(",")}`,
  );

  console.log("[5] no Dockerfile -> graceful defaults (no throw) ...");
  const r5 = inspectArchive(zip({ "index.html": "<html>" }), ZIP);
  assert(!r5.hasDockerfile, "should report no Dockerfile");
  assert(r5.dockerfilePath === "Dockerfile", "falls back to default path");
  assert(r5.port === DEFAULT_PORT, "falls back to default port");

  console.log("[6] EXPOSE without a literal port falls back to default ...");
  // A build-arg EXPOSE (EXPOSE $PORT) or any non-numeric value resolves to
  // no literal port; the inspector keeps the default rather than guessing.
  const r6 = inspectArchive(
    zip({ Dockerfile: "FROM x\nEXPOSE notaport\n" }),
    ZIP,
  );
  assert(r6.hasDockerfile, "Dockerfile still detected");
  assert(
    r6.port === DEFAULT_PORT,
    `no literal port -> default, got ${r6.port}`,
  );

  console.log("[7] garbage bytes -> defaults, never throws ...");
  const r7 = inspectArchive(strToU8("not an archive at all"), ZIP);
  assert(!r7.hasDockerfile, "garbage yields no Dockerfile");

  console.log(
    "[8] gzip bomb over the decompressed ceiling -> defaults, no OOM ...",
  );
  // 260MB of zeros compresses to a few hundred KB but inflates past the
  // 256MB ceiling in gunzipCapped, which aborts; inspectArchive swallows the
  // abort and returns DEFAULTS instead of exhausting process memory.
  const bomb = gzipSync(new Uint8Array(260 * 1024 * 1024));
  const r8 = inspectArchive(bomb, TGZ);
  assert(!r8.hasDockerfile, "bomb must degrade to defaults, not OOM/throw");

  console.log("");
  console.log("OK - source-inspect smoke");
}

main();
