#!/usr/bin/env node
import { type ArgsDef, defineCommand, runMain } from "citty";
import open from "open";
import manifest from "../package.json" with { type: "json" };
import { assertDockerReady, DockerError, openStack } from "./docker.js";
import { publicOriginOf, SetupRefusedError } from "./environment.js";
import { update } from "./install.js";
import {
  DEFAULT_DIRECTORY,
  type Env,
  type Installation,
  openInstallation,
} from "./installation.js";
import { createLogger, type Logger } from "./logger.js";
import type { InstallStep, SetupEvent } from "./settings.js";
import { startSetupServer } from "./setup-server.js";
import { readSignInCode } from "./sign-in-codes.js";

const STEP_LABEL: Record<InstallStep, string> = {
  configure: "Writing the settings",
  download: "Downloading",
  start: "Starting",
  admin: "Creating your admin account",
};

const commonArgs = {
  dir: {
    type: "string",
    description: "Where the settings are kept",
    default: DEFAULT_DIRECTORY,
  },
  quiet: { type: "boolean", description: "Print errors only", default: false },
} as const satisfies ArgsDef;

async function guarded(
  { quiet }: { quiet: boolean },
  action: (logger: Logger) => Promise<number>,
) {
  const logger = createLogger({ quiet });
  try {
    await assertDockerReady();
    process.exitCode = await action(logger);
  } catch (error) {
    const isExpected =
      error instanceof DockerError || error instanceof SetupRefusedError;
    logger.error(isExpected ? error.message : describeUnexpected(error));
    process.exitCode = 1;
  }
}

function describeUnexpected(error: unknown): string {
  return error instanceof Error
    ? (error.stack ?? error.message)
    : String(error);
}

async function requireInstalled(installation: Installation): Promise<Env> {
  const env = await installation.readEnv();
  if (!env.POSTGRES_PASSWORD) {
    throw new SetupRefusedError(
      `Nothing is installed in ${installation.directory}. Run \`npx stackberth\` first.`,
    );
  }
  return env;
}

function reportEvent(logger: Logger, event: SetupEvent) {
  switch (event.type) {
    case "step":
      logger.step(STEP_LABEL[event.step]);
      return;
    case "output":
      return;
    case "failed":
      logger.error(event.message);
      return;
    case "ready":
      logger.success(`Stackberth is running at ${event.url}`);
      return;
    case "sign-in-code":
      logger.highlight(event.code, `Sign-in code for ${event.email}`);
  }
}

function isRemoteShell(): boolean {
  return Boolean(process.env.SSH_CONNECTION);
}

const setup = defineCommand({
  meta: { name: "setup", description: "Install, or change the settings" },
  args: {
    ...commonArgs,
    port: {
      type: "string",
      description: "Port of the setup page (default: a free one)",
      default: "0",
    },
    open: {
      type: "boolean",
      description: "Open the setup page in the browser",
      default: true,
    },
  },
  async run({ args }) {
    await guarded(args, async (logger) => {
      const port = Number(args.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new SetupRefusedError("--port must be a number up to 65535");
      }
      const server = await startSetupServer({
        installation: openInstallation(args.dir),
        version: manifest.version,
        port,
        onEvent: (event) => reportEvent(logger, event),
      });
      // The link is the only way in, so it is printed in quiet mode too.
      process.stdout.write(
        `\n  Continue in your browser:\n  ${server.url}\n\n`,
      );
      if (isRemoteShell()) {
        logger.info(
          `On a remote server? Run this on your own computer first, then open the link:\n  ssh -L ${server.port}:127.0.0.1:${server.port} <user>@<server>`,
        );
      } else if (args.open) {
        await open(server.url).catch(() =>
          logger.warn("Could not open a browser. Open the link yourself."),
        );
      }
      const interrupted = new Promise<void>((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
      await Promise.race([server.finished, interrupted]);
      server.close();
      return 0;
    });
  },
});

type StackContext = { installation: Installation; env: Env; logger: Logger };

type StackCommand = {
  name: string;
  description: string;
  run: (context: StackContext) => Promise<number>;
};

function stackCommand({ name, description, run }: StackCommand) {
  return defineCommand({
    meta: { name, description },
    args: commonArgs,
    async run({ args }) {
      await guarded(args, async (logger) => {
        const installation = openInstallation(args.dir);
        const env = await requireInstalled(installation);
        return run({ installation, env, logger });
      });
    },
  });
}

const start = stackCommand({
  name: "start",
  description: "Start Stackberth",
  async run({ installation, env, logger }) {
    logger.step("Starting");
    await openStack(installation, env).start();
    logger.success(`Stackberth is running at ${publicOriginOf(env)}`);
    return 0;
  },
});

const stop = stackCommand({
  name: "stop",
  description: "Stop Stackberth and keep its data",
  run: ({ installation, env }) =>
    openStack(installation, env).attached(["down", "--remove-orphans"]),
});

const status = stackCommand({
  name: "status",
  description: "Show what is running",
  run: ({ installation, env }) =>
    openStack(installation, env).attached(["ps", "--all"]),
});

const logs = stackCommand({
  name: "logs",
  description: "Follow the logs",
  run: ({ installation, env }) =>
    openStack(installation, env).attached([
      "logs",
      "--follow",
      "--tail",
      "100",
    ]),
});

const code = stackCommand({
  name: "code",
  description: "Show the latest sign-in code of a local trial",
  async run({ installation, env, logger }) {
    const log = await openStack(installation, env).recentApiLog();
    const found = log.split("\n").map(readSignInCode).findLast(Boolean);
    if (!found) {
      logger.warn("No sign-in code in the last 15 minutes. Request one first.");
      return 1;
    }
    process.stdout.write(`${found.code}\n`);
    return 0;
  },
});

const upgrade = stackCommand({
  name: "update",
  description: "Move to the version of this command",
  async run({ installation, env, logger }) {
    logger.step(`Updating to ${manifest.version}`);
    await update(installation, env, manifest.version);
    logger.success(`Stackberth ${manifest.version} is running`);
    return 0;
  },
});

const DEFAULT_COMMAND = "setup";
const OWN_FLAGS = ["--help", "-h", "--version", "-v"];

// citty reads the value of a leading option as a command name.
function withDefaultCommand(args: string[]): string[] {
  const [first] = args;
  const startsWithOption = first?.startsWith("-") && !OWN_FLAGS.includes(first);
  return startsWithOption ? [DEFAULT_COMMAND, ...args] : args;
}

const main = defineCommand({
  meta: {
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
  },
  default: DEFAULT_COMMAND,
  subCommands: { setup, start, stop, status, logs, code, update: upgrade },
});

await runMain(main, { rawArgs: withDefaultCommand(process.argv.slice(2)) });
