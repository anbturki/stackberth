import { type Env, generatedKeys } from "./installation.js";
import {
  type Integration,
  MAIL_PROVIDERS,
  type MailSettings,
  type SetupInput,
  type SetupState,
} from "./settings.js";

const LOCAL_ORIGIN = "http://localhost:3600";
const LOCAL_DOMAIN = "localhost";
const HTTPS_KEY = "STACKBERTH_HTTPS";

type IntegrationSettings = {
  [K in Integration]: Extract<
    SetupInput["integrations"][K],
    { change: "set" }
  >["settings"];
};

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
    SOURCE_ARCHIVE_ENDPOINT: s.endpoint,
    SOURCE_ARCHIVE_BUCKET: s.sourceBucket,
    SOURCE_ARCHIVE_ACCESS_KEY_ID: s.accessKeyId,
    SOURCE_ARCHIVE_SECRET_ACCESS_KEY: s.secretAccessKey,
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

function mailEnv(mail: MailSettings): Env {
  if (mail.provider === "ses") {
    return {
      MAIL_PROVIDER: mail.provider,
      EMAIL_FROM: mail.from,
      SES_REGION: mail.region,
      SES_ACCESS_KEY_ID: mail.accessKeyId,
      SES_SECRET_ACCESS_KEY: mail.secretAccessKey,
    };
  }
  return {
    MAIL_PROVIDER: mail.provider,
    EMAIL_FROM: mail.from,
    CF_ACCOUNT_ID: mail.accountId,
    CLOUDFLARE_EMAIL_API_TOKEN: mail.apiToken,
  };
}

function siteEnv(site: SetupInput["site"]): Env {
  if (site.placement === "local") {
    return {
      PLATFORM_ROOT_DOMAIN: LOCAL_DOMAIN,
      STACKBERTH_PUBLIC_ORIGIN: LOCAL_ORIGIN,
      [HTTPS_KEY]: "",
      MAIL_PROVIDER: "console",
      ALLOW_CONSOLE_MAIL: "true",
    };
  }
  return {
    PLATFORM_ROOT_DOMAIN: site.domain,
    STACKBERTH_PUBLIC_ORIGIN: `https://${site.domain}`,
    [HTTPS_KEY]: site.https,
    ALLOW_CONSOLE_MAIL: "false",
  };
}

type IntegrationInput<Settings> =
  { change: "keep" | "off" } | { change: "set"; settings: Settings };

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
  ) => changedEnv(entry, INTEGRATION_KEYS[name], INTEGRATION_ENV[name]);
  return {
    ...change("tailscale", input.tailscale),
    ...change("appDomain", input.appDomain),
    ...change("builds", input.builds),
    ...change("github", input.github),
    ...change("google", input.google),
  };
}

export class SetupRefusedError extends Error {}

export function applySetup(
  current: Env,
  input: SetupInput,
  version: string,
): Env {
  const next: Env = {
    ...generatedKeys(),
    ...current,
    STACKBERTH_VERSION: version,
    SEED_ADMIN_EMAIL: input.admin.email,
    ...siteEnv(input.site),
    ...integrationEnv(input.integrations),
  };
  if (input.site.placement === "domain" && input.mail.change === "set") {
    Object.assign(next, mailEnv(input.mail.settings));
  }
  if (input.site.placement === "domain" && !mailProviderOf(next)) {
    throw new SetupRefusedError(
      "Set up email first: people sign in with a code sent by email.",
    );
  }
  return next;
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
  return env.STACKBERTH_PUBLIC_ORIGIN || LOCAL_ORIGIN;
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
    installed: Boolean(env.POSTGRES_PASSWORD),
    adminEmail: env.SEED_ADMIN_EMAIL ?? "",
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
