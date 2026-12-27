import { connect } from "node:net";
import {
  findResources,
  foreignDirectory,
  hasStoredData,
  openStack,
  type ProjectResources,
  type Stack,
} from "./docker.js";
import {
  applySetup,
  hasSavedProject,
  isInstalled,
  ownProjectOf,
  PROJECT_KEY,
  portOf,
  projectOf,
  publicOriginOf,
  usesConsoleMail,
} from "./environment.js";
import { type Env, type Installation, projectFor } from "./installation.js";
import { SetupRefusedError } from "./refusal.js";
import type { SetupEvent, SetupInput } from "./settings.js";
import { readSignInCode } from "./sign-in-codes.js";

type InstallOptions = {
  installation: Installation;
  input: SetupInput;
  version: string;
  emit: (event: SetupEvent) => void;
  relaysCodes: boolean;
  signal: AbortSignal;
};

function isPortTaken(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: "127.0.0.1" });
    const settle = (isTaken: boolean) => {
      socket.destroy();
      resolve(isTaken);
    };
    socket.once("connect", () => settle(true));
    socket.once("error", () => settle(false));
  });
}

async function assertProjectIsOwn(
  { directory }: Installation,
  { resources, project }: { resources: ProjectResources; project: string },
) {
  const other = await foreignDirectory(resources, directory);
  if (other === undefined) return;
  throw new SetupRefusedError(
    `Docker already runs a project named ${project} from ${other}. Set COMPOSE_PROJECT_NAME to another name for this installation.`,
  );
}

async function assertNothingIsInTheWay(
  installation: Installation,
  current: Env,
  next: { project: string; port: number },
) {
  const resources = await findResources(next.project);
  if (!isInstalled(current)) {
    if (await hasStoredData(next.project)) {
      throw new SetupRefusedError(
        `Docker still holds data from an earlier installation (${next.project}_postgres-data), but ${installation.directory}/.env is missing. Restore that file, or remove the old volume if you no longer need its data.`,
      );
    }
  }
  if (!hasSavedProject(current)) {
    await assertProjectIsOwn(installation, {
      resources,
      project: next.project,
    });
  }
  const usesNewPort =
    resources.containers.length === 0 || portOf(current) !== next.port;
  if (usesNewPort && (await isPortTaken(next.port))) {
    throw new SetupRefusedError(
      `Port ${next.port} is already used by another program. Choose another port for Stackberth.`,
    );
  }
}

export async function install(options: InstallOptions): Promise<void> {
  const { installation, input, version, emit, relaysCodes, signal } = options;
  const onLine = (line: string) => emit({ type: "output", line });

  emit({ type: "step", step: "configure" });
  const current = await installation.readEnv();
  const env = applySetup(current, input, {
    version,
    project: projectFor(installation.directory),
  });
  await installation.assertWritable();
  await assertNothingIsInTheWay(installation, current, {
    project: projectOf(env),
    port: input.app.port,
  });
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

  if (relaysCodes && usesConsoleMail(env)) relaySignInCodes(stack, emit);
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
  const project = ownProjectOf(env);
  if (!hasSavedProject(env)) {
    const resources = await findResources(project);
    await assertProjectIsOwn(installation, { resources, project });
  }
  const next = { ...env, [PROJECT_KEY]: project, STACKBERTH_VERSION: version };
  await installation.writeComposeFiles();
  await installation.writeEnv(next);
  const stack = openStack(installation, next);
  try {
    await stack.pull();
  } catch (error) {
    await installation.writeEnv(env);
    throw error;
  }
  await stack.start();
}
