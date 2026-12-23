import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Two candidate paths bridge cwd differences: Next 16 standalone server.js
// does process.chdir(__dirname) (apps/web), turbo dev runs from the repo
// root. Tested in node_modules/next/dist/build/utils.js:1084.
const DISK_LOCATIONS = {
  "install.sh": ["apps/web/public/install.sh", "public/install.sh"],
  "join.sh": ["apps/web/public/join.sh", "public/join.sh"],
} as const;

export type ScriptBasename = keyof typeof DISK_LOCATIONS;

const LOG_PREFIX = "[vendored-script]";

/**
 * Loads a vendored bootstrap script out of apps/web/public.
 *
 * Returns null (after logging) when no source could be read.
 */
export async function readVendoredScript(
  basename: ScriptBasename,
): Promise<string | null> {
  const candidates = DISK_LOCATIONS[basename];
  let lastErr: unknown;
  for (const candidate of candidates) {
    try {
      // turbopackIgnore keeps the tracer from walking the whole project
      // because of this cwd-relative read (the remedy Next's own "unexpected
      // file in NFT list" warning prescribes, and what next/dist itself does
      // in server/load-manifest.external.js). public/ ships next to the
      // standalone server either way.
      const path = resolve(
        /* turbopackIgnore: true */ process.cwd(),
        candidate,
      );
      return await readFile(/* turbopackIgnore: true */ path, "utf8");
    } catch (err) {
      lastErr = err;
    }
  }
  console.error(`${LOG_PREFIX} no candidate path resolved for ${basename}`, {
    cwd: process.cwd(),
    candidates: [...candidates],
    lastErr: describeError(lastErr),
  });
  return null;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
