import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { usesAutomaticHttps, usesTailscale } from "./environment.js";
import { COMPOSE_FILE, type Env, type Installation } from "./installation.js";

const PROJECT = process.env.COMPOSE_PROJECT_NAME ?? "stackberth";
const DATA_VOLUME = `${PROJECT}_postgres-data`;
const API_SERVICE = "api";
const KEPT_OUTPUT_LINES = 40;

export class DockerError extends Error {}

type RunOptions = {
  cwd?: string;
  onLine?: (line: string) => void;
  signal?: AbortSignal;
};

function run(args: readonly string[], options: RunOptions = {}) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("docker", args, {
      cwd: options.cwd,
      signal: options.signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const lines: string[] = [];
    const collect = (line: string) => {
      lines.push(line);
      options.onLine?.(line);
    };
    createInterface({ input: child.stdout }).on("line", collect);
    createInterface({ input: child.stderr }).on("line", collect);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(lines.join("\n"));
        return;
      }
      const tail = lines.slice(-KEPT_OUTPUT_LINES).join("\n").trim();
      reject(new DockerError(tail || `docker exited with code ${code}`));
    });
  });
}

function runAttached(args: readonly string[], cwd: string) {
  return new Promise<number>((resolve, reject) => {
    const child = spawn("docker", args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

export async function assertDockerReady(): Promise<void> {
  try {
    await run(["compose", "version"]);
  } catch {
    throw new DockerError(
      "Docker with the Compose plugin is required. Install it from https://docs.docker.com/get-docker/ and run this command again.",
    );
  }
  try {
    await run(["info", "--format", "{{.ServerVersion}}"]);
  } catch {
    throw new DockerError(
      "Docker is installed but not reachable. Start it, check that your user may use it, and run this command again.",
    );
  }
}

export async function hasStoredData(): Promise<boolean> {
  const volumes = await run(["volume", "ls", "--format", "{{.Name}}"]);
  return volumes.split("\n").includes(DATA_VOLUME);
}

function composeFiles(env: Env): string[] {
  const files: string[] = [COMPOSE_FILE.base];
  if (usesTailscale(env)) files.push(COMPOSE_FILE.tailscale);
  if (usesAutomaticHttps(env)) files.push(COMPOSE_FILE.https);
  return files.flatMap((file) => ["-f", file]);
}

export type Stack = {
  pull: (onLine?: (line: string) => void) => Promise<void>;
  start: (onLine?: (line: string) => void) => Promise<void>;
  createAdmin: (admin: { name: string; email: string }) => Promise<void>;
  followApiLog: (onLine: (line: string) => void) => void;
  recentApiLog: () => Promise<string>;
  attached: (args: readonly string[]) => Promise<number>;
};

export function openStack(
  installation: Installation,
  env: Env,
  signal?: AbortSignal,
): Stack {
  const cwd = installation.directory;
  const compose = (...args: string[]) => [
    "compose",
    ...composeFiles(env),
    ...args,
  ];

  return {
    async pull(onLine) {
      await run(compose("--progress", "plain", "pull", "--policy", "missing"), {
        cwd,
        onLine,
        signal,
      });
    },
    async start(onLine) {
      await run(
        compose(
          "--progress",
          "plain",
          "up",
          "--detach",
          "--no-build",
          "--remove-orphans",
          "--wait",
        ),
        { cwd, onLine, signal },
      );
    },
    async createAdmin({ name, email }) {
      await run(
        compose(
          "exec",
          "-T",
          API_SERVICE,
          "bun",
          "scripts/seed-platform.ts",
          "--email",
          email,
          "--name",
          name,
        ),
        { cwd },
      );
    },
    followApiLog(onLine) {
      run(
        compose(
          "logs",
          "--follow",
          "--no-log-prefix",
          "--tail",
          "0",
          API_SERVICE,
        ),
        { cwd, onLine, signal },
      ).catch(() => undefined);
    },
    recentApiLog: () =>
      run(compose("logs", "--no-log-prefix", "--since", "15m", API_SERVICE), {
        cwd,
      }),
    attached: (args) => runAttached(compose(...args), cwd),
  };
}
