import { readFile, stat } from "node:fs/promises";
import { text } from "node:stream/consumers";
import type { z } from "zod";
import { EXIT_CODE, SetupRefusedError } from "./refusal.js";
import {
  findSetting,
  GROUPS,
  OPTIONAL_GROUPS,
  SETTINGS,
  type Setting,
  VARIABLE_PREFIX,
} from "./setting-names.js";
import {
  INTEGRATIONS,
  type InstallRequest,
  installSchema,
  type SetupState,
} from "./settings.js";

const STDIN = "-";
const OFF = "off";
const OTHERS_MAY_READ = 0o044;

type Group = Record<string, unknown>;
type Given = {
  groups: Record<string, Group | typeof OFF>;
  continueWithout: string[];
};

export type SettingFlags = {
  file: string | undefined;
  values: Record<string, string>;
  off: string[];
  continueWithout: string[];
};

export type GatheredSettings = {
  request: InstallRequest;
  secretsFromEnvironment: string[];
  isFileReadableByOthers: boolean;
};

function invalid(message: string) {
  return new SetupRefusedError(message, EXIT_CODE.invalidSettings);
}

function isRecord(value: unknown): value is Group {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readSource(file: string): Promise<string> {
  if (file === STDIN) return text(process.stdin);
  try {
    return await readFile(file, "utf8");
  } catch {
    throw invalid(`Could not read the settings file ${file}.`);
  }
}

async function readableByOthers(file: string): Promise<boolean> {
  if (file === STDIN || process.platform === "win32") return false;
  return ((await stat(file)).mode & OTHERS_MAY_READ) !== 0;
}

// Errors name the setting only: the parser's own message quotes the file.
function parseFile(content: string): Given {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw invalid("The settings file is not valid JSON.");
  }
  if (!isRecord(parsed)) {
    throw invalid("The settings file must hold one JSON object.");
  }
  const { continueWithout = [], ...rest } = parsed;
  if (!Array.isArray(continueWithout)) {
    throw invalid("continueWithout must be a list of names.");
  }
  const groups: Given["groups"] = {};
  for (const [name, value] of Object.entries(rest)) {
    if (!GROUPS.includes(name)) {
      throw invalid(
        `Unknown setting ${name}. Known names: ${GROUPS.join(", ")}.`,
      );
    }
    const isOff = value === OFF && OPTIONAL_GROUPS.includes(name);
    if (!isOff && !isRecord(value)) {
      throw invalid(`${name} must hold its settings.`);
    }
    groups[name] = isRecord(value) ? { ...value } : OFF;
  }
  return { groups, continueWithout: continueWithout.map(String) };
}

function environmentValues() {
  const names = Object.keys(process.env).filter((name) =>
    name.startsWith(VARIABLE_PREFIX),
  );
  const unknown = names.find((name) =>
    SETTINGS.every(({ variable }) => variable !== name),
  );
  if (unknown) throw invalid(`Unknown setting ${unknown} in the environment.`);
  return SETTINGS.flatMap((setting) => {
    const value = process.env[setting.variable];
    return value ? [{ setting, value }] : [];
  });
}

function put(given: Given, { group, field }: Setting, value: string) {
  const current = given.groups[group];
  if (current === OFF) throw invalid(`${group} is both set and off.`);
  given.groups[group] = { ...current, [field]: value };
}

function change(group: Group | typeof OFF | undefined) {
  if (group === undefined) return { change: "keep" };
  if (group === OFF) return { change: "off" };
  return { change: "set", settings: group };
}

function withDefaults({ groups, continueWithout }: Given, state: SetupState) {
  const site: Group = isRecord(groups.site) ? groups.site : state.site;
  const admin = isRecord(groups.admin) ? groups.admin : {};
  const email = admin.email ?? (state.adminEmail || undefined);
  const impliedPlacement = site.domain === undefined ? "local" : "domain";
  return {
    app: { ...state.app, ...(isRecord(groups.app) ? groups.app : {}) },
    site: { ...site, placement: site.placement ?? impliedPlacement },
    admin: {
      ...admin,
      email,
      // Used only when this account does not exist yet.
      name: admin.name ?? (state.installed ? email : undefined),
    },
    mail: change(groups.mail),
    integrations: Object.fromEntries(
      INTEGRATIONS.map((name) => [name, change(groups[name])]),
    ),
    continueWithout,
  };
}

function describeIssue({ path, message }: z.core.$ZodIssue): string {
  const names = path
    .map(String)
    .filter((part) => part !== "integrations" && part !== "settings");
  const setting = findSetting(names[0] ?? "", names[1] ?? "");
  if (!setting) return `${names.join(".")}: ${message}`;
  const sources = setting.isSecret
    ? setting.variable
    : `--${setting.flag} or ${setting.variable}`;
  return `${names.join(".")}: ${message} (${sources})`;
}

export async function gatherSettings(
  flags: SettingFlags,
  state: SetupState,
): Promise<GatheredSettings> {
  const given: Given =
    flags.file === undefined
      ? { groups: {}, continueWithout: [] }
      : parseFile(await readSource(flags.file));
  const fromEnvironment = environmentValues();
  for (const { setting, value } of fromEnvironment) put(given, setting, value);
  for (const setting of SETTINGS) {
    const value = flags.values[setting.flag];
    if (value !== undefined) put(given, setting, value);
  }
  for (const name of flags.off) {
    if (!OPTIONAL_GROUPS.includes(name)) {
      throw invalid(`--off accepts: ${OPTIONAL_GROUPS.join(", ")}.`);
    }
    if (isRecord(given.groups[name])) {
      throw invalid(`${name} is both set and off.`);
    }
    given.groups[name] = OFF;
  }
  given.continueWithout.push(...flags.continueWithout);

  const parsed = installSchema.safeParse(withDefaults(given, state));
  if (!parsed.success) {
    const issues = parsed.error.issues.map(describeIssue);
    throw invalid(`These settings need a change:\n${issues.join("\n")}`);
  }
  return {
    request: parsed.data,
    secretsFromEnvironment: fromEnvironment
      .filter(({ setting }) => setting.isSecret)
      .map(({ setting }) => setting.variable),
    isFileReadableByOthers:
      flags.file !== undefined && (await readableByOthers(flags.file)),
  };
}
