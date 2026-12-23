import { hasStoredData, openStack, type Stack } from "./docker.js";
import {
  applySetup,
  publicOriginOf,
  SetupRefusedError,
  usesConsoleMail,
} from "./environment.js";
import type { Env, Installation } from "./installation.js";
import type { SetupEvent, SetupInput } from "./settings.js";
import { readSignInCode } from "./sign-in-codes.js";

type InstallOptions = {
  installation: Installation;
  input: SetupInput;
  version: string;
  emit: (event: SetupEvent) => void;
  signal: AbortSignal;
};

export async function install(options: InstallOptions): Promise<void> {
  const { installation, input, version, emit, signal } = options;
  const onLine = (line: string) => emit({ type: "output", line });

  emit({ type: "step", step: "configure" });
  const current = await installation.readEnv();
  if (!current.POSTGRES_PASSWORD && (await hasStoredData())) {
    throw new SetupRefusedError(
      `Docker still holds data from an earlier installation, but ${installation.directory}/.env is missing. Restore that file, or remove the old volume if you no longer need its data.`,
    );
  }
  const env = applySetup(current, input, version);
  await installation.writeComposeFiles();
  await installation.writeEnv(env);

  const stack = openStack(installation, env, signal);
  emit({ type: "step", step: "download" });
  await stack.pull(onLine);
  emit({ type: "step", step: "start" });
  await stack.start(onLine);
  emit({ type: "step", step: "admin" });
  await stack.createAdmin(input.admin);
  emit({ type: "ready", url: publicOriginOf(env) });

  if (usesConsoleMail(env)) relaySignInCodes(stack, emit);
}

function relaySignInCodes(stack: Stack, emit: (event: SetupEvent) => void) {
  stack.followApiLog((line) => {
    const found = readSignInCode(line);
    if (found) emit({ type: "sign-in-code", ...found });
  });
}

export async function update(
  installation: Installation,
  env: Env,
  version: string,
): Promise<void> {
  const next = { ...env, STACKBERTH_VERSION: version };
  await installation.writeComposeFiles();
  await installation.writeEnv(next);
  const stack = openStack(installation, next);
  await stack.pull();
  await stack.start();
}
