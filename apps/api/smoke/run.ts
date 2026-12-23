// Smoke runner. Discovers every *.ts in this directory (except itself), spawns
// each in its own `bun` process, and reports pass/skip/fail. Exit non-zero on
// any fail. Run it with `bun run smoke` from the workspace root.
//
// Convention: a smoke script exits 78 (sysexits EX_CONFIG) when its required
// env vars aren't set - the runner treats that as `skip` not `fail`. Any other
// non-zero exit counts as `fail`.
//
// Singleton: a PID lockfile prevents two concurrent runs from racing on shared
// live state (CF DNS records, DB rows). The second run exits fast with a
// pointer to the first.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SELF = "run.ts";
const SKIP_EXIT = 78;
// Sentinel for a smoke the runner had to kill (never a real process exit code
// from a smoke). Guards against a smoke that hangs on exit - e.g. an open DB
// pool keeping the event loop alive - stalling the whole serial suite forever.
const TIMED_OUT = 124;
const SMOKE_TIMEOUT_MS = Number(
  process.env.STACKBERTH_SMOKE_TIMEOUT_MS ?? 120_000,
);
const LOCK_PATH =
  process.env.STACKBERTH_SMOKE_LOCK ?? "/tmp/stackberth-smoke.lock";

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock(): void {
  if (existsSync(LOCK_PATH)) {
    const raw = readFileSync(LOCK_PATH, "utf8").trim();
    const prev = Number(raw);
    if (Number.isFinite(prev) && isAlive(prev)) {
      console.error(
        `another smoke run is in flight (pid ${prev}); refusing to race. ` +
          `Wait for it, or remove ${LOCK_PATH} if you're sure it's stale.`,
      );
      process.exit(1);
    }
    console.warn(
      `[smoke] reclaiming stale lock at ${LOCK_PATH} (prev pid ${raw} not alive)`,
    );
  }
  writeFileSync(LOCK_PATH, String(process.pid));
}

function releaseLock(): void {
  try {
    if (existsSync(LOCK_PATH)) {
      const raw = readFileSync(LOCK_PATH, "utf8").trim();
      if (Number(raw) === process.pid) unlinkSync(LOCK_PATH);
    }
  } catch {
    // best effort; container teardown reaps /tmp anyway
  }
}

acquireLock();
process.on("exit", releaseLock);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(sig, () => {
    releaseLock();
    process.exit(sig === "SIGINT" ? 130 : sig === "SIGTERM" ? 143 : 129);
  });
}

const filter = process.argv[2];
const all = (await readdir(HERE))
  .filter((f) => f.endsWith(".ts") && f !== SELF)
  .sort();
const files = filter ? all.filter((f) => f.includes(filter)) : all;
if (files.length === 0) {
  console.error(filter ? `no smokes match: ${filter}` : "no smokes found");
  process.exit(1);
}

const start = Date.now();
let pass = 0,
  skip = 0,
  fail = 0;
const summary: string[] = [];

for (const f of files) {
  const t0 = Date.now();
  process.stdout.write(`\n=== ${f}\n`);
  const exit = await new Promise<number>((resolve) => {
    const child = spawn("bun", [join(HERE, f)], { stdio: "inherit" });
    let settled = false;
    const settle = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code);
    };
    const timer = setTimeout(() => {
      console.error(
        `\n[smoke] ${f} exceeded ${SMOKE_TIMEOUT_MS}ms - killing. ` +
          "A hang on exit usually means an open handle (DB pool, listener); " +
          "close it (closeDb) so the process ends.",
      );
      child.kill("SIGKILL");
      settle(TIMED_OUT);
    }, SMOKE_TIMEOUT_MS);
    child.on("close", (code) => settle(code ?? 1));
  });
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  if (exit === 0) {
    pass++;
    summary.push(`  pass  ${f}  ${dt}s`);
  } else if (exit === SKIP_EXIT) {
    skip++;
    summary.push(`  skip  ${f}  ${dt}s`);
  } else if (exit === TIMED_OUT) {
    fail++;
    summary.push(`  FAIL  ${f}  ${dt}s  timed out (>${SMOKE_TIMEOUT_MS}ms)`);
  } else {
    fail++;
    summary.push(`  FAIL  ${f}  ${dt}s  exit=${exit}`);
  }
}

const total = ((Date.now() - start) / 1000).toFixed(1);
console.log(`\n--- smoke summary (${total}s) ---`);
for (const line of summary) console.log(line);
console.log(`\n${pass} pass, ${skip} skip, ${fail} fail\n`);
process.exit(fail > 0 ? 1 : 0);
