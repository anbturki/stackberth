import { z } from "zod";
import {
  adminSchema,
  appSchema,
  CHECK_TARGETS,
  integrationSchemas,
  isSecret,
  mailSchema,
  placementSchema,
} from "./settings.js";

export const VARIABLE_PREFIX = "STACKBERTH_SETUP_";

export const GROUP_SCHEMAS = {
  app: appSchema,
  site: placementSchema,
  admin: adminSchema,
  mail: mailSchema,
  ...integrationSchemas,
} as const;
export const GROUPS = Object.keys(GROUP_SCHEMAS);

// Groups that can be left out, or turned off by name.
export const OPTIONAL_GROUPS: readonly string[] = CHECK_TARGETS;

export type Setting = {
  group: string;
  field: string;
  flag: string;
  variable: string;
  isSecret: boolean;
  choices: string[];
};

const kebab = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function unwrap(schema: unknown): unknown {
  const isWrapper =
    schema instanceof z.ZodOptional || schema instanceof z.ZodDefault;
  return isWrapper ? unwrap(schema.unwrap()) : schema;
}

function choicesOf(schema: unknown): string[] {
  if (schema instanceof z.ZodEnum) return schema.options.map(String);
  if (schema instanceof z.ZodLiteral) return [...schema.values].map(String);
  return [];
}

function shapesOf(schema: z.ZodType): Record<string, unknown>[] {
  if (schema instanceof z.ZodDiscriminatedUnion) {
    return schema.options.flatMap((option) =>
      option instanceof z.ZodObject ? [option.shape] : [],
    );
  }
  return schema instanceof z.ZodObject ? [schema.shape] : [];
}

function settingsOf(group: string, schema: z.ZodType): Setting[] {
  const settings = new Map<string, Setting>();
  for (const shape of shapesOf(schema)) {
    for (const [field, wrapped] of Object.entries(shape)) {
      const inner = unwrap(wrapped);
      const flag = kebab(`${group}-${field}`);
      const known = settings.get(field);
      const choices = [...(known?.choices ?? []), ...choicesOf(inner)];
      settings.set(field, {
        group,
        field,
        flag,
        variable: `${VARIABLE_PREFIX}${flag.replaceAll("-", "_").toUpperCase()}`,
        isSecret:
          known?.isSecret || (inner instanceof z.ZodType && isSecret(inner)),
        choices: [...new Set(choices)],
      });
    }
  }
  return [...settings.values()];
}

export const SETTINGS: readonly Setting[] = Object.entries(
  GROUP_SCHEMAS,
).flatMap(([group, schema]) => settingsOf(group, schema));

export function findSetting(group: string, field: string) {
  return SETTINGS.find(
    (setting) => setting.group === group && setting.field === field,
  );
}
