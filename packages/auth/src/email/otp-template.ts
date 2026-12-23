import {
  PLATFORM_BRAND_NAME,
  PLATFORM_TENANT_ID,
  PROJECT_URL,
} from "@aliturki/stackberth-common/constants";
import type { TenantRow } from "@aliturki/stackberth-db";
import { escapeHtml } from "./escape";

export const OTP_EMAIL_TYPES = [
  "sign-in",
  "email-verification",
  "forget-password",
  "change-email",
] as const;
export type OtpEmailType = (typeof OTP_EMAIL_TYPES)[number];

const OTP_COPY: Record<OtpEmailType, { heading: string; body: string }> = {
  "sign-in": {
    heading: "Your sign-in code",
    body: "Enter this code to finish signing in.",
  },
  "email-verification": {
    heading: "Verify your email",
    body: "Enter this code to confirm your email address.",
  },
  "forget-password": {
    heading: "Your verification code",
    body: "Enter this code to continue.",
  },
  "change-email": {
    heading: "Confirm your new email",
    body: "Enter this code to confirm your new email address.",
  },
};

const DEFAULT_PRIMARY = "#10b981";

function brandHeader(tenant: TenantRow | null): string {
  const name = escapeHtml(tenant?.displayName ?? PLATFORM_BRAND_NAME);
  if (tenant?.logoUrl && tenant.whiteLabel) {
    return `<img src="${escapeHtml(tenant.logoUrl)}" alt="${name}" height="32" style="display:block;height:32px;border:0;outline:none;" />`;
  }
  return `<span style="font-family:Helvetica,Arial,sans-serif;font-size:18px;font-weight:600;color:#111;">${name}</span>`;
}

function footerLine(tenant: TenantRow | null): string {
  if (!tenant || tenant.whiteLabel || tenant.id === PLATFORM_TENANT_ID) {
    return "";
  }
  return `<p style="margin:24px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#888;text-align:center;">Powered by <a href="${PROJECT_URL}" style="color:#888;text-decoration:underline;">Stackberth</a></p>`;
}

export function renderOtpEmail(input: {
  otp: string;
  type: OtpEmailType;
  tenant: TenantRow | null;
  expiryMinutes: number;
}): { heading: string; html: string } {
  const { heading, body } = OTP_COPY[input.type];
  const primary = input.tenant?.primaryColor ?? DEFAULT_PRIMARY;
  const otp = escapeHtml(input.otp);
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f4;">
<span style="display:none;visibility:hidden;opacity:0;height:0;width:0;font-size:1px;line-height:1px;color:#f4f4f4;">${escapeHtml(heading)}: ${otp}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:6px;border:1px solid #e5e5e5;">
<tr><td style="padding:24px 24px 8px;">${brandHeader(input.tenant)}</td></tr>
<tr><td style="padding:8px 24px 0;">
<h1 style="margin:0 0 12px;font-family:Helvetica,Arial,sans-serif;font-size:20px;color:#111;">${escapeHtml(heading)}</h1>
<p style="margin:0 0 20px;font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#333;">${escapeHtml(body)}</p>
<div style="margin:0 0 20px;padding:16px;background:#f7f7f7;border:1px solid #e5e5e5;border-radius:4px;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${primary};">${otp}</div>
<p style="margin:0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#888;">This code expires in ${input.expiryMinutes} minutes. If you didn't request it, you can ignore this email.</p>
</td></tr>
<tr><td style="padding:16px 24px 24px;"></td></tr>
</table>
${footerLine(input.tenant)}
</td></tr>
</table>
</body>
</html>`;
  return { heading, html };
}
