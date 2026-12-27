import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { type TenantRow, tenantsRepository } from "@stackberth/db";
import { config } from "stackberth-common/config";
import {
  MAIL_PROVIDER,
  OTP_EXPIRES_IN_SECONDS,
  PLATFORM_BRAND_NAME,
  PLATFORM_ROOT_DOMAIN,
  PLATFORM_TENANT_ID,
  TENANT_ID_HEADER,
} from "stackberth-common/constants";
import { email } from "stackberth-core/clients";
import * as tenantSvc from "../tenant";
import { type OtpEmailType, renderOtpEmail } from "./otp-template";

const PLATFORM_FROM_ADDRESS = `no-reply@${PLATFORM_ROOT_DOMAIN}`;

async function resolveTenantFromRequest(
  request: Request | undefined,
): Promise<TenantRow | null> {
  if (!request) return null;
  const headerId = request.headers.get(TENANT_ID_HEADER);
  if (headerId) {
    const row = await tenantsRepository.getById(headerId).catch((err) => {
      console.warn(
        "[mail] tenant lookup by header failed; falling back to host",
        err instanceof Error ? err.message : err,
      );
      return null;
    });
    if (row) return row;
  }
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return tenantSvc.resolveTenantByHost(host);
}

export function deriveFromAddress(tenant: TenantRow | null): string {
  if (tenant?.customDomain && tenant.whiteLabel) {
    return `no-reply@${tenant.customDomain}`;
  }
  return config.EMAIL_FROM ?? PLATFORM_FROM_ADDRESS;
}

export function deriveSubject(base: string, tenant: TenantRow | null): string {
  if (!tenant || tenant.id === PLATFORM_TENANT_ID) return base;
  return `[${tenant.displayName}] ${base}`;
}

// RFC 5322: strip CR/LF + characters that need quoting in a display-name.
function safeFromName(raw: string): string {
  return raw.replace(/[\r\n"<>,;:@]/g, "").trim() || PLATFORM_BRAND_NAME;
}

export function deriveFromName(tenant: TenantRow | null): string {
  return safeFromName(tenant?.displayName ?? PLATFORM_BRAND_NAME);
}

let sesClient: SESv2Client | null = null;
function getSesClient(): SESv2Client {
  if (sesClient) return sesClient;
  const region = config.SES_REGION;
  const accessKeyId = config.SES_ACCESS_KEY_ID;
  const secretAccessKey = config.SES_SECRET_ACCESS_KEY;
  if (!region || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "SES_REGION / SES_ACCESS_KEY_ID / SES_SECRET_ACCESS_KEY required but MAIL_PROVIDER=ses",
    );
  }
  sesClient = new SESv2Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });
  return sesClient;
}

async function sendViaSes(payload: {
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const command = new SendEmailCommand({
    FromEmailAddress: payload.from,
    Destination: { ToAddresses: [payload.to] },
    ...(config.EMAIL_REPLY_TO
      ? { ReplyToAddresses: [config.EMAIL_REPLY_TO] }
      : {}),
    Content: {
      Simple: {
        Subject: { Data: payload.subject, Charset: "UTF-8" },
        Body: { Html: { Data: payload.html, Charset: "UTF-8" } },
      },
    },
  });
  await getSesClient().send(command);
}

async function dispatch(input: {
  to: string;
  heading: string;
  html: string;
  tenant: TenantRow | null;
}): Promise<void> {
  const fromAddress = deriveFromAddress(input.tenant);
  // Quote display name so RFC 5322 atom-specials like `.` don't trip strict MTAs.
  const from = `"${deriveFromName(input.tenant)}" <${fromAddress}>`;
  const subject = deriveSubject(input.heading, input.tenant);

  if (config.MAIL_PROVIDER === MAIL_PROVIDER.console) {
    console.info(
      `[mail] from=${fromAddress} to=${input.to} subject=${JSON.stringify(subject)}`,
    );
    return;
  }
  if (config.MAIL_PROVIDER === MAIL_PROVIDER.cloudflare) {
    await sendViaCloudflare({
      from,
      to: input.to,
      subject,
      html: input.html,
    });
    return;
  }
  if (config.MAIL_PROVIDER === MAIL_PROVIDER.smtp) {
    await sendViaSmtp({ from, to: input.to, subject, html: input.html });
    return;
  }
  await sendViaSes({ from, to: input.to, subject, html: input.html });
}

async function sendViaSmtp(payload: {
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  if (!config.SMTP_HOST) {
    throw new Error("SMTP_HOST required but MAIL_PROVIDER=smtp");
  }
  await email.sendSmtpEmail(
    {
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      security: config.SMTP_SECURITY,
      username: config.SMTP_USERNAME,
      password: config.SMTP_PASSWORD,
    },
    { ...payload, replyTo: config.EMAIL_REPLY_TO },
  );
}

async function sendViaCloudflare(payload: {
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const apiToken = config.CLOUDFLARE_EMAIL_API_TOKEN;
  const accountId = config.CF_ACCOUNT_ID;
  if (!apiToken || !accountId) {
    throw new Error(
      "CLOUDFLARE_EMAIL_API_TOKEN / CF_ACCOUNT_ID required but MAIL_PROVIDER=cloudflare",
    );
  }
  await email.sendCloudflareEmail(
    { accountId, apiToken },
    {
      ...payload,
      ...(config.EMAIL_REPLY_TO ? { replyTo: config.EMAIL_REPLY_TO } : {}),
    },
  );
}

export async function sendOtpEmail(input: {
  to: string;
  otp: string;
  type: OtpEmailType;
  request?: Request;
}): Promise<void> {
  // Log the code in console mode so local dev signs in without a mail sender.
  if (config.MAIL_PROVIDER === MAIL_PROVIDER.console) {
    console.info(`[mail] OTP for ${input.to} (${input.type}): ${input.otp}`);
  }
  const tenant = await resolveTenantFromRequest(input.request);
  const { heading, html } = renderOtpEmail({
    otp: input.otp,
    type: input.type,
    tenant,
    expiryMinutes: Math.round(OTP_EXPIRES_IN_SECONDS / 60),
  });
  await dispatch({ to: input.to, heading, html, tenant });
}
