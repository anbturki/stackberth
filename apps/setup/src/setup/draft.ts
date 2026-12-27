import {
  adminSchema,
  appSchema,
  type Change,
  type CheckInput,
  checkSchema,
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
  SMTP_DEFAULTS,
  setupSchema,
} from "stackberth/settings";
import type { Step } from "./steps";

export type Values = Record<string, string>;
export type Errors = Record<string, string>;

export type Draft = {
  app: Values;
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
    app: { ...state.app, port: String(state.app.port) },
    placement: state.site.placement,
    domain: state.site.placement === "domain" ? state.site.domain : "",
    https: state.site.placement === "domain" ? state.site.https : "automatic",
    account: { name: "", email: state.adminEmail },
    mailChange: state.mailProvider ? "keep" : "set",
    mailProvider: state.mailProvider ?? MAIL_PROVIDERS[0],
    mail: {
      smtp: {
        port: String(SMTP_DEFAULTS.port),
        security: SMTP_DEFAULTS.security,
      },
      ses: {},
      cloudflare: {},
    },
    integrations: {
      tailscale: initial("tailscale"),
      appDomain: initial("appDomain"),
      builds: initial("builds"),
      github: initial("github"),
      google: initial("google"),
    },
  };
}

export function withStorageRegion(draft: Draft, region: string): Draft {
  const { builds } = draft.integrations;
  const values = { ...builds.values, region };
  return {
    ...draft,
    integrations: { ...draft.integrations, builds: { ...builds, values } },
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

type Shape = Record<
  string,
  { safeParse: (value: unknown) => { success: boolean } }
>;

function filledIn(values: Values, shape: Shape): Values {
  const entries = Object.entries(shape).flatMap(([name, schema]) => {
    const value = values[name]?.trim() ?? "";
    const isOptional = schema.safeParse(undefined).success;
    return value === "" && isOptional ? [] : [[name, value]];
  });
  return Object.fromEntries(entries);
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
  const shape =
    mailSchema.options.find(
      (option) => option.shape.provider.value === provider,
    )?.shape ?? {};
  return { ...filledIn(draft.mail[provider], shape), provider };
}

function integrationErrors(draft: Draft): Errors {
  const errors: Errors = {};
  for (const name of INTEGRATIONS) {
    const { change, values } = draft.integrations[name];
    if (change !== "set") continue;
    const schema = integrationSchemas[name];
    const result = schema.safeParse(filledIn(values, schema.shape));
    Object.assign(errors, errorsOf(result.error?.issues, `${name}.`));
  }
  return errors;
}

export function validateStep(step: Step, draft: Draft): Errors {
  switch (step) {
    case "location":
      return {
        ...errorsOf(placementSchema.safeParse(siteOf(draft)).error?.issues),
        ...errorsOf(appSchema.safeParse(draft.app).error?.issues, "app."),
      };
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

function mailInput(draft: Draft) {
  if (draft.placement === "local" || draft.mailChange === "keep") {
    return { change: "keep" };
  }
  return { change: "set", settings: mailOf(draft) };
}

export function toMailCheck(draft: Draft): CheckInput {
  const integrations = Object.fromEntries(
    INTEGRATIONS.map((name) => [name, { change: "keep" }]),
  );
  return checkSchema.parse({ mail: mailInput(draft), integrations });
}

export function toSetupInput(draft: Draft) {
  const integrations = Object.fromEntries(
    INTEGRATIONS.map((name) => {
      const { change, values } = draft.integrations[name];
      if (draft.placement === "local") return [name, { change: "keep" }];
      if (change === "set") {
        const settings = filledIn(values, integrationSchemas[name].shape);
        return [name, { change, settings }];
      }
      return [name, { change }];
    }),
  );
  return setupSchema.parse({
    app: draft.app,
    site: siteOf(draft),
    admin: draft.account,
    mail: mailInput(draft),
    integrations,
  });
}
