#!/usr/bin/env node
import { confirm, isCancel } from "@clack/prompts";
import { type ArgsDef, defineCommand, runMain } from "citty";
import open from "open";
import manifest from "../package.json" with { type: "json" };
import { assertDockerReady, DockerError, openStack } from "./docker.js";
import { isInstalled, publicOriginOf } from "./environment.js";
import { update } from "./install.js";
import {
  DEFAULT_DIRECTORY,
  type Env,
  type Installation,
  openInstallation,
} from "./installation.js";
import { createLogger, type Logger } from "./logger.js";
import { EXIT_CODE, type ExitCode, SetupRefusedError } from "./refusal.js";
import { runScriptedSetup } from "./scripted-setup.js";
import { OPTIONAL_GROUPS, SETTINGS } from "./setting-names.js";
import type { SettingFlags } from "./setting-sources.js";
import type { InstallStep, SetupEvent } from "./settings.js";
import { startSetupServer } from "./setup-server.js";
import { readSignInCode } from "./sign-in-codes.js";
import { describePlan, planUninstall, uninstall } from "./uninstall.js";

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

function assertKnownArguments(rawArgs: readonly string[], known: ArgsDef) {
  const names = new Set(Object.keys(known));
  for (const argument of rawArgs) {
    if (!argument.startsWith("--")) continue;
    const name = argument.slice(2).split("=")[0]?.replace(/^no-/, "") ?? "";
    if (names.has(name)) continue;
    const secret = SETTINGS.find(({ flag }) => flag === name);
    throw new SetupRefusedError(
      secret
        ? `--${name} is not accepted: other people on this machine can read a command line. Use ${secret.variable} or a settings file.`
        : `Unknown option --${name}. Run the command with --help to see them.`,
      EXIT_CODE.invalidSettings,
    );
  }
}

type GuardedOptions = {
  args: { quiet: boolean; _: string[] };
  rawArgs: readonly string[];
  known: ArgsDef;
};

async function guarded(
  { args, rawArgs, known }: GuardedOptions,
  action: (logger: Logger) => Promise<number>,
) {
  const logger = createLogger(args);
  try {
    assertKnownArguments(rawArgs, known);
    if (args._.length > 0) {
      throw new SetupRefusedError(
        "There is a value without an option in this command.",
        EXIT_CODE.invalidSettings,
      );
    }
    await assertDockerReady();
    process.exitCode = await action(logger);
  } catch (error) {
    const isExpected =
      error instanceof DockerError || error instanceof SetupRefusedError;
    logger.error(isExpected ? error.message : describeUnexpected(error));
    process.exitCode =
      error instanceof SetupRefusedError ? error.exitCode : EXIT_CODE.failed;
  }
}

function describeUnexpected(error: unknown): string {
  return error instanceof Error
    ? (error.stack ?? error.message)
    : String(error);
}

async function requireInstalled(installation: Installation): Promise<Env> {
  const env = await installation.readEnv();
  if (!isInstalled(env) || !(await installation.hasComposeFiles())) {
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
    case "checked":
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

const settingArgs: ArgsDef = Object.fromEntries(
  SETTINGS.filter(({ isSecret }) => !isSecret).map((setting) => [
    setting.flag,
    {
      type: "string",
      description: `Sets ${setting.group}.${setting.field} without the page`,
      valueHint: setting.choices.join("|") || "value",
    },
  ]),
);

const setupArgs = {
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
  page: {
    type: "boolean",
    description: "Ask on a page",
    negativeDescription: "Take every setting from options and the environment",
    default: true,
  },
  settings: {
    type: "string",
    description: "Take the settings from a JSON file, or from stdin with -",
    valueHint: "file",
  },
  off: {
    type: "string",
    description: "Turn these off, separated by commas",
    valueHint: OPTIONAL_GROUPS.join(","),
  },
  "continue-without": {
    type: "string",
    description:
      "Go on when the service behind these cannot be reached, separated by commas",
    valueHint: OPTIONAL_GROUPS.join(","),
  },
} as const satisfies ArgsDef;
const allSetupArgs: ArgsDef = { ...setupArgs, ...settingArgs };

const splitList = (list: unknown): string[] =>
  typeof list === "string" ? list.split(",").map((name) => name.trim()) : [];

function settingFlagsOf(args: Record<string, unknown>): SettingFlags {
  const values: Record<string, string> = {};
  for (const { flag } of SETTINGS) {
    const value = args[flag];
    if (typeof value === "string") values[flag] = value;
  }
  return {
    file: typeof args.settings === "string" ? args.settings : undefined,
    values,
    off: splitList(args.off),
    continueWithout: splitList(args["continue-without"]),
  };
}

function needsPage(page: boolean, flags: SettingFlags): boolean {
  return (
    page &&
    flags.file === undefined &&
    Object.keys(flags.values).length === 0 &&
    flags.off.length === 0 &&
    flags.continueWithout.length === 0
  );
}

type PageOptions = {
  installation: Installation;
  port: string;
  openBrowser: boolean;
};

async function runSetupPage(
  { installation, port: givenPort, openBrowser }: PageOptions,
  logger: Logger,
): Promise<ExitCode> {
  const port = Number(givenPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new SetupRefusedError(
      "--port must be a number up to 65535",
      EXIT_CODE.invalidSettings,
    );
  }
  const server = await startSetupServer({
    installation,
    version: manifest.version,
    port,
    onEvent: (event) => reportEvent(logger, event),
  });
  // The link is the only way in, so it is printed in quiet mode too.
  process.stdout.write(`\n  Continue in your browser:\n  ${server.url}\n\n`);
  if (isRemoteShell()) {
    logger.info(
      `On a remote server? Run this on your own computer first, then open the link:\n  ssh -L ${server.port}:127.0.0.1:${server.port} <user>@<server>`,
    );
  } else if (openBrowser) {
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
  return EXIT_CODE.done;
}

const setup = defineCommand({
  meta: { name: "setup", description: "Install, or change the settings" },
  args: allSetupArgs,
  async run({ args, rawArgs }) {
    const { dir, quiet, port, open: openBrowser, page } = args;
    const options = { quiet: Boolean(quiet), _: args._ };
    await guarded(
      { args: options, rawArgs, known: allSetupArgs },
      async (logger) => {
        const installation = openInstallation(String(dir));
        const flags = settingFlagsOf(args);
        if (needsPage(Boolean(page), flags)) {
          return runSetupPage(
            {
              installation,
              port: String(port),
              openBrowser: Boolean(openBrowser),
            },
            logger,
          );
        }
        return runScriptedSetup({
          installation,
          version: manifest.version,
          flags,
          logger,
          onEvent: (event) => reportEvent(logger, event),
        });
      },
    );
  },
});

const uninstallArgs = {
  ...commonArgs,
  "delete-data": {
    type: "boolean",
    description:
      "Also delete the database, the settings and the keys, for good",
    default: false,
  },
  yes: {
    type: "boolean",
    description: "Do not ask before removing",
    default: false,
  },
} as const satisfies ArgsDef;

async function isRemovalConfirmed(deleteData: boolean): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new SetupRefusedError(
      "Nothing was removed. To remove what is listed without a question, add --yes.",
      EXIT_CODE.invalidSettings,
    );
  }
  const answer = await confirm({
    message: deleteData
      ? "Remove all of this? The data cannot be brought back."
      : "Remove this and keep the data?",
    initialValue: false,
  });
  return !isCancel(answer) && answer;
}

const remove = defineCommand({
  meta: {
    name: "uninstall",
    description: "Remove Stackberth, and keep its data unless you say so",
  },
  args: uninstallArgs,
  async run({ args, rawArgs }) {
    await guarded({ args, rawArgs, known: uninstallArgs }, async (logger) => {
      const installation = openInstallation(args.dir);
      const deleteData = args["delete-data"];
      const plan = await planUninstall(installation, { deleteData });
      process.stdout.write(`${describePlan(plan)}\n`);
      if (!args.yes && !(await isRemovalConfirmed(deleteData))) {
        logger.info("Nothing was removed.");
        return EXIT_CODE.done;
      }
      await uninstall(installation, plan);
      logger.success("Stackberth is removed");
      if (!deleteData) {
        logger.info(
          `Your data and ${installation.directory}/.env are kept, and belong together. Run \`npx stackberth\` to install again with them, or \`npx stackberth uninstall --delete-data\` to delete them. Add the same --dir if you used one.`,
        );
      }
      return EXIT_CODE.done;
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
    async run({ args, rawArgs }) {
      await guarded({ args, rawArgs, known: commonArgs }, async (logger) => {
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
  subCommands: {
    setup,
    start,
    stop,
    status,
    logs,
    code,
    update: upgrade,
    uninstall: remove,
  },
});

await runMain(main, { rawArgs: withDefaultCommand(process.argv.slice(2)) });
