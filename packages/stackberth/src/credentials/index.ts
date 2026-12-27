import {
  type CheckInput,
  type CheckReport,
  type CheckTarget,
  INTEGRATIONS,
  type Integration,
  type IntegrationInput,
  type IntegrationSettings,
  type MailProvider,
  type MailSettings,
  type MailSettingsOf,
} from "../settings.js";
import { checkAppDomain } from "./app-domain.js";
import { checkBuilds } from "./builds.js";
import type { Checker } from "./checker.js";
import { checkCloudflareEmail } from "./cloudflare-email.js";
import { checkGithub } from "./github.js";
import { checkGoogle } from "./google.js";
import {
  createProviderRequest,
  type Send,
  UnreachableError,
} from "./provider-request.js";
import { checkSes } from "./ses.js";
import { checkSmtp } from "./smtp.js";
import { checkTailscale } from "./tailscale.js";

export type { Send } from "./provider-request.js";

const CHECK_TIMEOUT_MS = 10_000;

const MAIL_CHECKERS: { [P in MailProvider]: Checker<MailSettingsOf<P>> } = {
  smtp: checkSmtp,
  ses: checkSes,
  cloudflare: checkCloudflareEmail,
};

const INTEGRATION_CHECKERS: {
  [K in Integration]: Checker<IntegrationSettings[K]>;
} = {
  tailscale: checkTailscale,
  appDomain: checkAppDomain,
  builds: checkBuilds,
  github: checkGithub,
  google: checkGoogle,
};

type CheckOptions = { send: Send; signal: AbortSignal };

async function runCheck<Settings>(
  target: CheckTarget,
  checker: Checker<Settings>,
  settings: Settings,
  { send, signal }: CheckOptions,
): Promise<CheckReport> {
  const limit = AbortSignal.any([
    signal,
    AbortSignal.timeout(CHECK_TIMEOUT_MS),
  ]);
  try {
    const request = createProviderRequest(send, limit);
    return { target, results: await checker(settings, request, limit) };
  } catch (error) {
    if (!(error instanceof UnreachableError)) throw error;
    const result = { kind: "unreachable", message: error.message } as const;
    return { target, results: [result] };
  }
}

function checkMail(settings: MailSettings, options: CheckOptions) {
  switch (settings.provider) {
    case "smtp":
      return runCheck("mail", MAIL_CHECKERS.smtp, settings, options);
    case "ses":
      return runCheck("mail", MAIL_CHECKERS.ses, settings, options);
    case "cloudflare":
      return runCheck("mail", MAIL_CHECKERS.cloudflare, settings, options);
  }
}

function checkIntegration<K extends Integration>(
  name: K,
  input: { [P in K]: IntegrationInput<IntegrationSettings[P]> },
  options: CheckOptions,
) {
  const entry = input[name];
  if (entry.change !== "set") return [];
  return [runCheck(name, INTEGRATION_CHECKERS[name], entry.settings, options)];
}

export function checkCredentials(
  { mail, integrations }: CheckInput,
  options: CheckOptions,
): Promise<CheckReport[]> {
  const mailChecks =
    mail.change === "set" ? [checkMail(mail.settings, options)] : [];
  const integrationChecks = INTEGRATIONS.flatMap((name) =>
    checkIntegration(name, integrations, options),
  );
  return Promise.all([...mailChecks, ...integrationChecks]);
}
