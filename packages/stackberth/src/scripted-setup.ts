import { join } from "node:path";
import { checkSettings } from "./checked-settings.js";
import { describeSetup, usesConsoleMail } from "./environment.js";
import { install } from "./install.js";
import type { Installation } from "./installation.js";
import type { Logger } from "./logger.js";
import { EXIT_CODE, type ExitCode, SetupRefusedError } from "./refusal.js";
import { findSetting } from "./setting-names.js";
import { gatherSettings, type SettingFlags } from "./setting-sources.js";
import {
  type CheckReport,
  type CheckResult,
  detectedRegion,
  type SetupEvent,
} from "./settings.js";

type ScriptedSetupOptions = {
  installation: Installation;
  version: string;
  flags: SettingFlags;
  logger: Logger;
  onEvent: (event: SetupEvent) => void;
};

function describeResult(target: string, result: CheckResult): string {
  if (result.kind === "accepted") return "";
  if (result.kind !== "refused") return `${target}: ${result.message}`;
  const setting = findSetting(target, result.field);
  const name = setting ? ` (${setting.variable})` : "";
  return `${target}.${result.field}: ${result.message}${name}`;
}

function describeReport({ target, results }: CheckReport): string[] {
  return results
    .map((result) => describeResult(target, result))
    .filter(Boolean);
}

function refuse(blocking: readonly CheckReport[]): never {
  const isRefused = blocking.some(({ results }) =>
    results.some(({ kind }) => kind === "refused"),
  );
  const details = blocking.flatMap(describeReport).join("\n");
  if (isRefused) {
    throw new SetupRefusedError(
      `Some settings were not accepted. Nothing was saved.\n${details}`,
      EXIT_CODE.credentialRefused,
    );
  }
  const names = blocking.map(({ target }) => target).join(",");
  throw new SetupRefusedError(
    `Some settings could not be checked. Nothing was saved.\n${details}\nTry again, or go on without this check: --continue-without ${names}`,
    EXIT_CODE.providerUnreachable,
  );
}

export async function runScriptedSetup(
  options: ScriptedSetupOptions,
): Promise<ExitCode> {
  const { installation, version, flags, logger, onEvent } = options;
  const state = describeSetup(await installation.readEnv(), version);
  const { request, ...sources } = await gatherSettings(flags, state);
  if (sources.isFileReadableByOthers) {
    logger.warn(
      `Other people on this machine can read ${flags.file}. Run: chmod 600 ${flags.file}`,
    );
  }
  const stopping = new AbortController();
  const stop = () => stopping.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    logger.step("Checking your settings with each service");
    const { signal } = stopping;
    const checked = await checkSettings(request, { send: fetch, signal });
    if (signal.aborted) return EXIT_CODE.failed;
    if (checked.blocking.length > 0) refuse(checked.blocking);
    const open = checked.reports.flatMap(describeReport);
    if (open.length > 0) logger.info(`Not checked:\n${open.join("\n")}`);
    const region = detectedRegion(checked.reports);
    if (region) logger.info(`Region of the build storage: ${region}`);
    if (sources.secretsFromEnvironment.length > 0) {
      const file = join(installation.directory, ".env");
      logger.info(
        `Stackberth needs these to run, so they are saved in ${file}:\n${sources.secretsFromEnvironment.join("\n")}`,
      );
    }
    await install({
      installation,
      input: checked.input,
      version,
      emit: onEvent,
      relaysCodes: false,
      signal,
    });
    if (usesConsoleMail(await installation.readEnv())) {
      logger.info(
        "No email is sent. Ask for a sign-in code on the sign-in page, then run: npx stackberth code",
      );
    }
    return EXIT_CODE.done;
  } finally {
    stop();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
