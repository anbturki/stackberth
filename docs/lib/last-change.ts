import { execFileSync } from "node:child_process";

function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

/** Date of the last commit that touched the paths, or nothing without full history. */
export function lastChange(...paths: string[]) {
  try {
    if (git("rev-parse", "--is-shallow-repository") === "true") return;
    return git("log", "-1", "--format=%cI", "--", ...paths) || undefined;
  } catch {
    return;
  }
}
