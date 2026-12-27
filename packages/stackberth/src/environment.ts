import { DEFAULT_PROJECT, type Env, generatedKeys } from "./installation.js";
import { EXIT_CODE, SetupRefusedError } from "./refusal.js";
import {
  APP_DEFAULTS,
  type AppSettings,
  type Integration,
  type IntegrationInput,
  type IntegrationSettings,
  MAIL_PROVIDERS,
  type MailProvider,
  type MailSettings,
  type MailSettingsOf,
  type SetupInput,
  type SetupState,
} from "./settings.js";

const LOCAL_DOMAIN = "localhost";
const HTTPS_KEY = "STACKBERTH_HTTPS";
export const PROJECT_KEY = "COMPOSE_PROJECT_NAME";
const DEFAULT_STORAGE_REGION = "auto";

const INTEGRATION_ENV: {
  [K in Integration]: (settings: IntegrationSettings[K]) => Env;
} = {
  tailscale: (s) => ({
    TS_AUTHKEY: s.authKey,
    TAILSCALE_OAUTH_CLIENT_ID: s.oauthClientId,
    TAILSCALE_OAUTH_CLIENT_SECRET: s.oauthClientSecret,
    TAILSCALE_TAILNET: s.tailnet,
    TAILSCALE_MAGIC_DNS_SUFFIX: s.magicDnsSuffix,
  }),
  appDomain: (s) => ({
    TENANT_APP_ZONE: s.zone,
    TENANT_APP_ZONE_ID: s.zoneId,
    CLOUDFLARE_API_TOKEN: s.apiToken,
    PLATFORM_ACME_EMAIL: s.certificateEmail,
  }),
  builds: (s) => ({
    REGISTRY_STORAGE_ENDPOINT: s.endpoint,
    REGISTRY_STORAGE_BUCKET: s.registryBucket,
    REGISTRY_STORAGE_ACCESS_KEY_ID: s.accessKeyId,
    REGISTRY_STORAGE_SECRET_ACCESS_KEY: s.secretAccessKey,
    REGISTRY_STORAGE_REGION: s.region ?? DEFAULT_STORAGE_REGION,
    SOURCE_ARCHIVE_ENDPOINT: s.endpoint,
    SOURCE_ARCHIVE_BUCKET: s.sourceBucket,
    SOURCE_ARCHIVE_ACCESS_KEY_ID: s.accessKeyId,
    SOURCE_ARCHIVE_SECRET_ACCESS_KEY: s.secretAccessKey,
    SOURCE_ARCHIVE_REGION: s.region ?? DEFAULT_STORAGE_REGION,
  }),
  github: (s) => ({
    GITHUB_APP_ID: s.appId,
    GITHUB_APP_SLUG: s.slug,
    GITHUB_APP_CLIENT_ID: s.clientId,
    GITHUB_APP_CLIENT_SECRET: s.clientSecret,
    GITHUB_APP_WEBHOOK_SECRET: s.webhookSecret,
    GITHUB_APP_PRIVATE_KEY_BASE64: Buffer.from(`${s.privateKey}\n`).toString(
      "base64",
    ),
  }),
  google: (s) => ({
    GOOGLE_CLIENT_ID: s.clientId,
    GOOGLE_CLIENT_SECRET: s.clientSecret,
  }),
};

const INTEGRATION_KEYS: Record<Integration, readonly string[]> = {
  tailscale: [
    "TS_AUTHKEY",
    "TAILSCALE_OAUTH_CLIENT_ID",
    "TAILSCALE_OAUTH_CLIENT_SECRET",
    "TAILSCALE_TAILNET",
    "TAILSCALE_MAGIC_DNS_SUFFIX",
  ],
  appDomain: [
    "TENANT_APP_ZONE",
    "TENANT_APP_ZONE_ID",
    "CLOUDFLARE_API_TOKEN",
    "PLATFORM_ACME_EMAIL",
  ],
  builds: [
    "REGISTRY_STORAGE_ENDPOINT",
    "REGISTRY_STORAGE_BUCKET",
    "REGISTRY_STORAGE_ACCESS_KEY_ID",
    "REGISTRY_STORAGE_SECRET_ACCESS_KEY",
    "SOURCE_ARCHIVE_ENDPOINT",
    "SOURCE_ARCHIVE_BUCKET",
    "SOURCE_ARCHIVE_ACCESS_KEY_ID",
    "SOURCE_ARCHIVE_SECRET_ACCESS_KEY",
  ],
  github: [
    "GITHUB_APP_ID",
    "GITHUB_APP_SLUG",
    "GITHUB_APP_CLIENT_ID",
    "GITHUB_APP_CLIENT_SECRET",
    "GITHUB_APP_WEBHOOK_SECRET",
    "GITHUB_APP_PRIVATE_KEY_BASE64",
  ],
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
};
const REGION_KEYS = ["REGISTRY_STORAGE_REGION", "SOURCE_ARCHIVE_REGION"];

const MAIL_ENV: { [P in MailProvider]: (mail: MailSettingsOf<P>) => Env } = {
  smtp: (mail) => ({
    SMTP_HOST: mail.host,
    SMTP_PORT: String(mail.port),
    SMTP_SECURITY: mail.security,
    SMTP_USERNAME: mail.username ?? "",
    SMTP_PASSWORD: mail.password ?? "",
  }),
  ses: (mail) => ({
    SES_REGION: mail.region,
    SES_ACCESS_KEY_ID: mail.accessKeyId,
    SES_SECRET_ACCESS_KEY: mail.secretAccessKey,
  }),
  cloudflare: (mail) => ({
    CF_ACCOUNT_ID: mail.accountId,
    CLOUDFLARE_EMAIL_API_TOKEN: mail.apiToken,
  }),
};

function providerEnv(mail: MailSettings): Env {
  switch (mail.provider) {
    case "smtp":
      return MAIL_ENV.smtp(mail);
    case "ses":
      return MAIL_ENV.ses(mail);
    case "cloudflare":
      return MAIL_ENV.cloudflare(mail);
  }
}

// CF_ACCOUNT_ID stays: other features of the api read it too.
const NO_MAIL_LOGIN: Env = {
  SMTP_USERNAME: "",
  SMTP_PASSWORD: "",
  SES_ACCESS_KEY_ID: "",
  SES_SECRET_ACCESS_KEY: "",
  CLOUDFLARE_EMAIL_API_TOKEN: "",
};

function mailEnv(mail: SetupInput["mail"]): Env {
  if (mail.change === "set") {
    const { settings } = mail;
    return {
      ...NO_MAIL_LOGIN,
      MAIL_PROVIDER: settings.provider,
      EMAIL_FROM: settings.from,
      EMAIL_REPLY_TO: settings.replyTo ?? "",
      ...providerEnv(settings),
    };
  }
  if (mail.change === "off") return { ...NO_MAIL_LOGIN, MAIL_PROVIDER: "" };
  return {};
}

const localOrigin = (port: number) => `http://localhost:${port}`;

function siteEnv(site: SetupInput["site"], { port }: AppSettings): Env {
  if (site.placement === "local") {
    return {
      PLATFORM_ROOT_DOMAIN: LOCAL_DOMAIN,
      STACKBERTH_PUBLIC_ORIGIN: localOrigin(port),
      [HTTPS_KEY]: "",
    };
  }
  return {
    PLATFORM_ROOT_DOMAIN: site.domain,
    STACKBERTH_PUBLIC_ORIGIN: `https://${site.domain}`,
    [HTTPS_KEY]: site.https,
  };
}

function appEnv({ port, name, imageSource }: AppSettings): Env {
  return {
    STACKBERTH_PORT: String(port),
    STACKBERTH_PLATFORM_NAME: name,
    STACKBERTH_IMAGE_SOURCE: imageSource,
  };
}

function changedEnv<Settings>(
  input: IntegrationInput<Settings>,
  keys: readonly string[],
  toEnv: (settings: Settings) => Env,
): Env {
  if (input.change === "set") return toEnv(input.settings);
  if (input.change === "keep") return {};
  return Object.fromEntries(keys.map((key) => [key, ""]));
}

function integrationEnv(input: SetupInput["integrations"]): Env {
  const change = <K extends Integration>(
    name: K,
    entry: IntegrationInput<IntegrationSettings[K]>,
    optionalKeys: readonly string[] = [],
  ) =>
    changedEnv(
      entry,
      [...INTEGRATION_KEYS[name], ...optionalKeys],
      INTEGRATION_ENV[name],
    );
  return {
    ...change("tailscale", input.tailscale),
    ...change("appDomain", input.appDomain),
    ...change("builds", input.builds, REGION_KEYS),
    ...change("github", input.github),
    ...change("google", input.google),
  };
}

type Release = { version: string; project: string };

export function applySetup(
  current: Env,
  input: SetupInput,
  { version, project }: Release,
): Env {
  const next: Env = {
    ...generatedKeys(),
    ...current,
    [PROJECT_KEY]: isInstalled(current) ? ownProjectOf(current) : project,
    STACKBERTH_VERSION: version,
    SEED_ADMIN_EMAIL: input.admin.email,
    ...appEnv(input.app),
    ...siteEnv(input.site, input.app),
    ...integrationEnv(input.integrations),
    ...mailEnv(input.mail),
  };
  if (mailProviderOf(next)) return { ...next, ALLOW_CONSOLE_MAIL: "false" };
  if (input.site.placement === "domain") {
    throw new SetupRefusedError(
      "Set up email first: people sign in with a code sent by email.",
      EXIT_CODE.invalidSettings,
    );
  }
  return { ...next, MAIL_PROVIDER: "console", ALLOW_CONSOLE_MAIL: "true" };
}

export function isInstalled(env: Env): boolean {
  return Boolean(env.POSTGRES_PASSWORD);
}

// Installations up to version 0.1.2 did not save their project name.
export function projectOf(env: Env): string {
  return (
    env[PROJECT_KEY] || process.env.COMPOSE_PROJECT_NAME || DEFAULT_PROJECT
  );
}

export function hasSavedProject(env: Env): boolean {
  return Boolean(env[PROJECT_KEY]);
}

// A name from the terminal can belong to another project, so nothing is
// changed or removed under it.
export function ownProjectOf(env: Env): string {
  const inherited = process.env.COMPOSE_PROJECT_NAME;
  if (hasSavedProject(env) || !inherited) return projectOf(env);
  throw new SetupRefusedError(
    `Your terminal sets ${PROJECT_KEY} to ${inherited}, and this installation did not save its own name. If you installed Stackberth under that name, add ${PROJECT_KEY}='${inherited}' to its .env file. If not, run: unset ${PROJECT_KEY}`,
  );
}

export function portOf(env: Env): number {
  return Number(env.STACKBERTH_PORT || APP_DEFAULTS.port);
}

export function mailProviderOf(env: Env) {
  return MAIL_PROVIDERS.find((name) => name === env.MAIL_PROVIDER) ?? null;
}

export function usesConsoleMail(env: Env): boolean {
  return mailProviderOf(env) === null;
}

export function usesTailscale(env: Env): boolean {
  return Boolean(env.TS_AUTHKEY);
}

export function usesAutomaticHttps(env: Env): boolean {
  return env[HTTPS_KEY] === "automatic";
}

export function publicOriginOf(env: Env): string {
  return env.STACKBERTH_PUBLIC_ORIGIN || localOrigin(portOf(env));
}

function siteOf(env: Env): SetupState["site"] {
  const domain = env.PLATFORM_ROOT_DOMAIN;
  if (!domain || domain === LOCAL_DOMAIN) return { placement: "local" };
  return {
    placement: "domain",
    domain,
    https: usesAutomaticHttps(env) ? "automatic" : "own-proxy",
  };
}

export function describeSetup(env: Env, version: string): SetupState {
  const isConfigured = (name: Integration) =>
    INTEGRATION_KEYS[name].every((key) => env[key]);
  return {
    version,
    installed: isInstalled(env),
    adminEmail: env.SEED_ADMIN_EMAIL ?? "",
    app: {
      port: portOf(env),
      name: env.STACKBERTH_PLATFORM_NAME || APP_DEFAULTS.name,
      imageSource: env.STACKBERTH_IMAGE_SOURCE || APP_DEFAULTS.imageSource,
    },
    site: siteOf(env),
    mailProvider: mailProviderOf(env),
    configured: {
      tailscale: isConfigured("tailscale"),
      appDomain: isConfigured("appDomain"),
      builds: isConfigured("builds"),
      github: isConfigured("github"),
      google: isConfigured("google"),
    },
  };
}
