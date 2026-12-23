import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

export const COMPOSE_FILE = {
  base: "compose.yaml",
  tailscale: "compose.tailscale.yaml",
  https: "compose.https.yaml",
} as const;

const ASSETS = fileURLToPath(new URL("../assets/", import.meta.url));
export const DEFAULT_DIRECTORY = join(homedir(), ".stackberth");
const FILE_HEADER =
  "# Written by `stackberth`. Run it again to change these settings.\n# Back up this file: stored secrets cannot be read without its keys.\n";

export type Env = Record<string, string>;

export type Installation = {
  directory: string;
  readEnv: () => Promise<Env>;
  writeEnv: (env: Env) => Promise<void>;
  writeComposeFiles: () => Promise<void>;
};

export function openInstallation(path: string): Installation {
  const directory = resolve(path);
  const envFile = join(directory, ".env");

  return {
    directory,
    async readEnv() {
      if (!existsSync(envFile)) return {};
      const parsed = parseEnv(await readFile(envFile, "utf8"));
      return Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value ?? ""]),
      );
    },
    async writeEnv(env) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const lines = Object.entries(env)
        .filter(([, value]) => value !== "")
        .map(([key, value]) => `${key}='${value}'`);
      const pending = `${envFile}.new`;
      await writeFile(pending, `${FILE_HEADER}${lines.join("\n")}\n`, {
        mode: 0o600,
      });
      await chmod(pending, 0o600);
      await rename(pending, envFile);
    },
    async writeComposeFiles() {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await Promise.all(
        Object.values(COMPOSE_FILE).map((file) =>
          copyFile(join(ASSETS, file), join(directory, file)),
        ),
      );
    },
  };
}

export function generatedKeys(): Env {
  const key = () => randomBytes(32).toString("base64");
  return {
    POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
    BETTER_AUTH_SECRET: key(),
    STACKBERTH_CREDENTIALS_ENC_KEY: key(),
    SECRETS_KEK_BASE64: key(),
  };
}
