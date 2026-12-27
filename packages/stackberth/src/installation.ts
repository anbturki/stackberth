import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { COMPOSE_FILE } from "./compose-files.js";
import { SetupRefusedError } from "./refusal.js";

const ASSETS = fileURLToPath(new URL("../assets/", import.meta.url));
export const DEFAULT_DIRECTORY = join(homedir(), ".stackberth");
export const DEFAULT_PROJECT = "stackberth";
const ENV_FILE = ".env";
const IGNORE_FILE = ".gitignore";
const IGNORES_ENV = /^\/?(\.env\*?|\*)$/m;
const MARK = "# Written by `stackberth`.";
const ENV_HEADER = `${MARK} Run it again to change these settings.\n# Back up this file: stored secrets cannot be read without its keys.\n`;

export type Env = Record<string, string>;

export type Installation = {
  directory: string;
  readEnv: () => Promise<Env>;
  assertWritable: () => Promise<void>;
  writeEnv: (env: Env) => Promise<void>;
  writeComposeFiles: () => Promise<void>;
  hasComposeFiles: () => Promise<boolean>;
  ownComposeFiles: () => Promise<string[]>;
  ownSettingsFiles: () => Promise<string[]>;
  removeFiles: (files: readonly string[]) => Promise<void>;
};

export function projectFor(directory: string): string {
  if (process.env.COMPOSE_PROJECT_NAME) return process.env.COMPOSE_PROJECT_NAME;
  if (directory === DEFAULT_DIRECTORY) return DEFAULT_PROJECT;
  const id = createHash("sha256").update(directory).digest("hex").slice(0, 8);
  return `${DEFAULT_PROJECT}-${id}`;
}

async function kindOf(path: string) {
  try {
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) return "link";
    if (stats.isDirectory()) return "directory";
    return stats.isFile() ? "file" : "other";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw error;
  }
}

async function readText(path: string): Promise<string> {
  return (await kindOf(path)) === "missing" ? "" : readFile(path, "utf8");
}

export function openInstallation(path: string): Installation {
  const directory = resolve(path);
  const envFile = join(directory, ENV_FILE);
  const composeNames = Object.values(COMPOSE_FILE);

  const isOwn = async (name: string): Promise<boolean> => {
    const file = join(directory, name);
    if ((await kindOf(file)) !== "file") return false;
    const text = await readFile(file, "utf8");
    if (text.startsWith(MARK)) return true;
    // Compose files had no mark up to version 0.1.2.
    const isCompose = composeNames.some((compose) => compose === name);
    if (!isCompose || !(await readText(envFile)).startsWith(MARK)) return false;
    const asset = await readFile(join(ASSETS, name), "utf8");
    return text.split("\n")[0] === asset.split("\n")[0];
  };

  const assertReplaceable = async (name: string) => {
    if ((await kindOf(join(directory, name))) === "missing") return;
    if (await isOwn(name)) return;
    throw new SetupRefusedError(
      `${join(directory, name)} was not made by this command, so it stays as it is. Move it away, or choose another folder with --dir.`,
    );
  };

  const assertRealDirectory = async () => {
    const kind = await kindOf(directory);
    if (kind === "missing" || kind === "directory") return;
    throw new SetupRefusedError(
      `${directory} is a link or a file. Choose a real folder with --dir.`,
    );
  };

  const replace = async (name: string, content: string) => {
    const pending = join(directory, `.env.${randomBytes(6).toString("hex")}`);
    try {
      await writeFile(pending, content, { mode: 0o600, flag: "wx" });
      await rename(pending, join(directory, name));
    } catch (error) {
      await rm(pending, { force: true });
      throw error;
    }
  };

  const ignoreEnv = async () => {
    const file = join(directory, IGNORE_FILE);
    if ((await kindOf(file)) !== "missing" && !(await isOwn(IGNORE_FILE))) {
      return;
    }
    await replace(IGNORE_FILE, `${MARK}\n.env*\n`);
  };

  const ownFilesIn = async (names: readonly string[]) => {
    const checked = await Promise.all(
      names.map(async (name) => ((await isOwn(name)) ? [name] : [])),
    );
    return checked.flat().map((name) => join(directory, name));
  };

  return {
    directory,
    async readEnv() {
      const parsed = parseEnv(await readText(envFile));
      return Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value ?? ""]),
      );
    },
    async assertWritable() {
      await assertRealDirectory();
      await Promise.all([ENV_FILE, ...composeNames].map(assertReplaceable));
      const ignoreFile = join(directory, IGNORE_FILE);
      const kind = await kindOf(ignoreFile);
      const isSafe =
        kind === "missing" ||
        (kind === "file" && IGNORES_ENV.test(await readText(ignoreFile)));
      if (!isSafe) {
        throw new SetupRefusedError(
          `${ignoreFile} does not leave out .env, which will hold keys. Add a line with .env to it, or choose another folder with --dir.`,
        );
      }
    },
    async writeEnv(env) {
      await this.assertWritable();
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await ignoreEnv();
      const lines = Object.entries(env)
        .filter(([, value]) => value !== "")
        .map(([key, value]) => `${key}='${value}'`);
      await replace(ENV_FILE, `${ENV_HEADER}${lines.join("\n")}\n`);
    },
    async writeComposeFiles() {
      await this.assertWritable();
      await mkdir(directory, { recursive: true, mode: 0o700 });
      for (const name of composeNames) {
        const asset = await readFile(join(ASSETS, name), "utf8");
        await replace(
          name,
          `${MARK} Changes are lost with each update.\n${asset}`,
        );
      }
    },
    hasComposeFiles: async () =>
      (await kindOf(join(directory, COMPOSE_FILE.base))) === "file",
    ownComposeFiles: () => ownFilesIn(composeNames),
    ownSettingsFiles: () => ownFilesIn([ENV_FILE, IGNORE_FILE]),
    async removeFiles(files) {
      for (const file of files) await rm(file);
      const isEmpty = (await readdir(directory)).length === 0;
      if (isEmpty) await rmdir(directory);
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
