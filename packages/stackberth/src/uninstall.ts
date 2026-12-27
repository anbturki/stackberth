import {
  findResources,
  foreignDirectory,
  type ProjectResources,
  removeResources,
} from "./docker.js";
import { isInstalled, ownProjectOf } from "./environment.js";
import type { Installation } from "./installation.js";
import { SetupRefusedError } from "./refusal.js";

export type UninstallPlan = {
  removed: ProjectResources & { files: string[] };
  kept: { volumes: string[]; files: string[] };
};

export async function planUninstall(
  installation: Installation,
  { deleteData }: { deleteData: boolean },
): Promise<UninstallPlan> {
  const env = await installation.readEnv();
  const [settingsFiles, composeFiles] = await Promise.all([
    installation.ownSettingsFiles(),
    installation.ownComposeFiles(),
  ]);
  if (!isInstalled(env) || settingsFiles.length === 0) {
    throw new SetupRefusedError(
      `Nothing made by this command is installed in ${installation.directory}.`,
    );
  }
  const project = ownProjectOf(env);
  const resources = await findResources(project);
  const other = await foreignDirectory(resources, installation.directory);
  if (other !== undefined) {
    throw new SetupRefusedError(
      `The containers of ${project} were started from ${other}, so they stay as they are. Run this again with --dir ${other}.`,
    );
  }
  const { containers, networks, volumes } = resources;
  if (deleteData) {
    return {
      removed: { ...resources, files: [...composeFiles, ...settingsFiles] },
      kept: { volumes: [], files: [] },
    };
  }
  return {
    removed: { containers, networks, volumes: [], files: composeFiles },
    kept: { volumes, files: settingsFiles },
  };
}

export function describePlan({ removed, kept }: UninstallPlan): string {
  const lines = (label: string, names: readonly string[]) =>
    names.map((name) => `  ${label} ${name}`);
  const describe = (part: Partial<UninstallPlan["removed"]>) => [
    ...lines(
      "container",
      (part.containers ?? []).map(({ name }) => name),
    ),
    ...lines("network", part.networks ?? []),
    ...lines("volume", part.volumes ?? []),
    ...lines("file", part.files ?? []),
  ];
  const deleted = describe(removed);
  const stays = describe(kept);
  return [
    "Will be removed:",
    ...(deleted.length > 0 ? deleted : ["  nothing"]),
    "Will stay:",
    ...stays,
    "  the downloaded images, which other installations may use",
  ].join("\n");
}

export async function uninstall(
  installation: Installation,
  { removed }: UninstallPlan,
): Promise<void> {
  await removeResources(removed);
  await installation.removeFiles(removed.files);
}
