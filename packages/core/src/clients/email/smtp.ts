import { createTransport } from "nodemailer";
import type { SmtpSecurity } from "stackberth-common/constants";

const TIMEOUT_MS = 15_000;

export type SmtpEmailConfig = {
  host: string;
  port: number;
  security: SmtpSecurity;
  username?: string;
  password?: string;
};

export type SmtpEmailInput = {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
};

export async function sendSmtpEmail(
  { host, port, security, username, password }: SmtpEmailConfig,
  input: SmtpEmailInput,
): Promise<void> {
  if (username && security === "none") {
    throw new Error("An SMTP login needs SMTP_SECURITY=tls or starttls");
  }
  const transport = createTransport({
    host,
    port,
    secure: security === "tls",
    requireTLS: security === "starttls",
    ignoreTLS: security === "none",
    auth: username ? { user: username, pass: password ?? "" } : undefined,
    // Without this, a server that offers no login is used without one.
    forceAuth: Boolean(username),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  await transport.sendMail(input);
}
