import {
  adminSchema,
  type Change,
  type HttpsMode,
  INTEGRATIONS,
  type Integration,
  integrationSchemas,
  MAIL_PROVIDERS,
  type MailProvider,
  mailSchema,
  type Placement,
  placementSchema,
  type SetupState,
  setupSchema,
} from "stackberth/settings";
import type { Step } from "./steps";

export type Values = Record<string, string>;
export type Errors = Record<string, string>;

export type Draft = {
  placement: Placement;
  domain: string;
  https: HttpsMode;
  account: Values;
  mailChange: Exclude<Change, "off">;
  mailProvider: MailProvider;
  mail: Record<MailProvider, Values>;
  integrations: Record<Integration, { change: Change; values: Values }>;
};

export function draftFrom(state: SetupState): Draft {
  const initial = (name: Integration) => {
    const change: Change = state.configured[name] ? "keep" : "off";
    return { change, values: {} };
  };
  return {
    placement: state.site.placement,
    domain: state.site.placement === "domain" ? state.site.domain : "",
    https: state.site.placement === "domain" ? state.site.https : "automatic",
    account: { name: "", email: state.adminEmail },
    mailChange: state.mailProvider ? "keep" : "set",
    mailProvider: state.mailProvider ?? MAIL_PROVIDERS[0],
    mail: { ses: {}, cloudflare: {} },
    integrations: {
      tailscale: initial("tailscale"),
      appDomain: initial("appDomain"),
      builds: initial("builds"),
      github: initial("github"),
      google: initial("google"),
    },
  };
}

type Issue = { path: PropertyKey[]; message: string };

function errorsOf(issues: readonly Issue[] | undefined, prefix = ""): Errors {
  const errors: Errors = {};
  for (const issue of issues ?? []) {
    const key = `${prefix}${issue.path.join(".")}`;
    errors[key] ??= issue.message;
  }
  return errors;
}

function blankAsEmpty(values: Values, names: readonly string[]): Values {
  return Object.fromEntries(names.map((name) => [name, values[name] ?? ""]));
}

function siteOf(draft: Draft) {
  if (draft.placement === "local") return { placement: draft.placement };
  return {
    placement: draft.placement,
    domain: draft.domain.trim().toLowerCase(),
    https: draft.https,
  };
}

function mailOf(draft: Draft) {
  const provider = draft.mailProvider;
  const names = Object.keys(
    mailSchema.options.find(
      (option) => option.shape.provider.value === provider,
    )?.shape ?? {},
  );
  return { ...blankAsEmpty(draft.mail[provider], names), provider };
}

function integrationErrors(draft: Draft): Errors {
  const errors: Errors = {};
  for (const name of INTEGRATIONS) {
    const { change, values } = draft.integrations[name];
    if (change !== "set") continue;
    const schema = integrationSchemas[name];
    const result = schema.safeParse(
      blankAsEmpty(values, Object.keys(schema.shape)),
    );
    Object.assign(errors, errorsOf(result.error?.issues, `${name}.`));
  }
  return errors;
}

export function validateStep(step: Step, draft: Draft): Errors {
  switch (step) {
    case "location":
      return errorsOf(placementSchema.safeParse(siteOf(draft)).error?.issues);
    case "account":
      return errorsOf(adminSchema.safeParse(draft.account).error?.issues);
    case "email":
      if (draft.mailChange === "keep") return {};
      return errorsOf(mailSchema.safeParse(mailOf(draft)).error?.issues);
    case "extras":
      return integrationErrors(draft);
    case "install":
      return {};
  }
}

export function toSetupInput(draft: Draft) {
  const keepsMail = draft.placement === "local" || draft.mailChange === "keep";
  const integrations = Object.fromEntries(
    INTEGRATIONS.map((name) => {
      const { change, values } = draft.integrations[name];
      if (draft.placement === "local") return [name, { change: "keep" }];
      if (change === "set") return [name, { change, settings: values }];
      return [name, { change }];
    }),
  );
  return setupSchema.parse({
    site: siteOf(draft),
    admin: draft.account,
    mail: keepsMail
      ? { change: "keep" }
      : { change: "set", settings: mailOf(draft) },
    integrations,
  });
}
