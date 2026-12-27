import { checkCredentials, type Send } from "./credentials/index.js";
import {
  blocksInstall,
  type CheckReport,
  detectedRegion,
  type InstallRequest,
  type SetupInput,
} from "./settings.js";

type CheckedSettings = {
  input: SetupInput;
  reports: CheckReport[];
  blocking: CheckReport[];
};

function withRegion(input: SetupInput, region: string | undefined): SetupInput {
  const { builds } = input.integrations;
  if (builds.change !== "set" || !region) return input;
  const settings = { ...builds.settings, region };
  return {
    ...input,
    integrations: { ...input.integrations, builds: { ...builds, settings } },
  };
}

export async function checkSettings(
  { continueWithout, ...input }: InstallRequest,
  options: { send: Send; signal: AbortSignal },
): Promise<CheckedSettings> {
  const reports = await checkCredentials(input, options);
  return {
    input: withRegion(input, detectedRegion(reports)),
    reports,
    blocking: reports.filter((report) =>
      blocksInstall(report, continueWithout),
    ),
  };
}
