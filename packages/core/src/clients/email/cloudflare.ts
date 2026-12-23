// Cloudflare Email Service, over the REST API rather than the Workers
// `EMAIL` binding: the console api runs inside a Container, where no Worker
// binding is reachable. Same service either way.
//
// POST /accounts/{account_id}/email/sending/send
// https://developers.cloudflare.com/email-service/api/send-emails/rest-api/
//
// The sending domain must be verified in the account or the send is rejected.

export type CloudflareEmailInput = {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
};

export type CloudflareEmailConfig = {
  accountId: string;
  apiToken: string;
};

export class CloudflareEmailError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "CloudflareEmailError";
  }
}

export async function sendCloudflareEmail(
  cfg: CloudflareEmailConfig,
  input: CloudflareEmailInput,
): Promise<void> {
  const body: Record<string, unknown> = {
    from: input.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
  };
  // Threading/reply routing rides in the optional headers bag rather than a
  // top-level field; the API has no reply_to of its own.
  if (input.replyTo) body.headers = { "Reply-To": input.replyTo };

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/email/sending/send`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.apiToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    // Body, not just the status: Cloudflare returns the actionable reason
    // (unverified sender domain, missing permission) only in the envelope.
    const detail = await res.text().catch(() => "");
    throw new CloudflareEmailError(
      res.status,
      `cloudflare email send failed (${res.status}): ${detail.slice(0, 500)}`,
    );
  }
}
