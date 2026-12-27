import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { createInterface } from "node:readline";
import { COMPOSE_FILE } from "./compose-files.js";
import { projectOf, usesAutomaticHttps, usesTailscale } from "./environment.js";
import type { Env, Installation } from "./installation.js";

const LABEL = {
  project: "com.docker.compose.project",
  directory: "com.docker.compose.project.working_dir",
  network: "com.docker.compose.network",
  volume: "com.docker.compose.volume",
} as const;
const OWN_NETWORKS = ["default"];
const OWN_VOLUMES = ["postgres-data", "tailscale-state", "proxy-data"];
const API_SERVICE = "api";
const KEPT_OUTPUT_LINES = 40;

export class DockerError extends Error {}

type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  onLine?: (line: string) => void;
  signal?: AbortSignal;
};

function run(args: readonly string[], options: RunOptions = {}) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("docker", args, {
      cwd: options.cwd,
      env: options.env,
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

type AttachedOptions = Required<Pick<RunOptions, "cwd" | "env">>;

function runAttached(args: readonly string[], { cwd, env }: AttachedOptions) {
  return new Promise<number>((resolve, reject) => {
    const child = spawn("docker", args, { cwd, env, stdio: "inherit" });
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

async function list(args: readonly string[]): Promise<string[]> {
  const output = await run(args);
  return output.split("\n").filter(Boolean);
}

function namesOfOwn(rows: readonly string[], own: readonly string[]) {
  return rows.flatMap((row) => {
    const [name = "", key = ""] = row.split("\t");
    return own.includes(key) ? [name] : [];
  });
}

export async function hasStoredData(project: string): Promise<boolean> {
  const volumes = await list(["volume", "ls", "--format", "{{.Name}}"]);
  return volumes.includes(`${project}_postgres-data`);
}

export type Container = { id: string; name: string; directory: string };
export type ProjectResources = {
  containers: Container[];
  networks: string[];
  volumes: string[];
};

export async function findResources(
  project: string,
): Promise<ProjectResources> {
  const filter = ["--filter", `label=${LABEL.project}=${project}`];
  const format = `{{.ID}}\t{{.Names}}\t{{.Label "${LABEL.directory}"}}`;
  const named = (label: string) => `{{.Name}}\t{{.Label "${label}"}}`;
  const [rows, networks, volumes] = await Promise.all([
    list(["ps", "--all", "--no-trunc", ...filter, "--format", format]),
    list(["network", "ls", ...filter, "--format", named(LABEL.network)]),
    list(["volume", "ls", ...filter, "--format", named(LABEL.volume)]),
  ]);
  const containers = rows.map((row) => {
    const [id = "", name = "", directory = ""] = row.split("\t");
    return { id, name, directory };
  });
  return {
    containers,
    networks: namesOfOwn(networks, OWN_NETWORKS),
    volumes: namesOfOwn(volumes, OWN_VOLUMES),
  };
}

const realPathOf = (path: string) => realpath(path).catch(() => path);

export async function foreignDirectory(
  { containers }: ProjectResources,
  directory: string,
): Promise<string | undefined> {
  const own = await realPathOf(directory);
  for (const container of containers) {
    if ((await realPathOf(container.directory)) !== own) {
      return container.directory;
    }
  }
  return undefined;
}

export async function removeResources({
  containers,
  networks,
  volumes,
}: ProjectResources): Promise<void> {
  const ids = containers.map(({ id }) => id);
  if (ids.length > 0) {
    await run(["stop", ...ids]);
    await run(["rm", ...ids]);
  }
  if (networks.length > 0) await run(["network", "rm", ...networks]);
  if (volumes.length > 0) await run(["volume", "rm", ...volumes]);
}

// Compose prefers the shell over .env, so a stray variable would win.
function withoutSettings(env: Env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !(name in env)),
  );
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
  const context = { cwd, env: withoutSettings(env) };
  const compose = (...args: string[]) => [
    "compose",
    "--project-name",
    projectOf(env),
    ...composeFiles(env),
    ...args,
  ];

  return {
    async pull(onLine) {
      await run(compose("--progress", "plain", "pull", "--policy", "missing"), {
        ...context,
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
        { ...context, onLine, signal },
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
        context,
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
        { ...context, onLine, signal },
      ).catch(() => undefined);
    },
    recentApiLog: () =>
      run(
        compose("logs", "--no-log-prefix", "--since", "15m", API_SERVICE),
        context,
      ),
    attached: (args) => runAttached(compose(...args), context),
  };
}
