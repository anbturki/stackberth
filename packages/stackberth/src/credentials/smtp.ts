import { createTransport } from "nodemailer";
import type { MailSettingsOf } from "../settings.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { UnreachableError } from "./provider-request.js";

const TIMEOUT_MS = 8_000;
const CERTIFICATE_ERROR =
  /certificate|altname|self[- ]signed|unable to verify/i;

type SmtpFailure = { code?: string; responseCode?: number; message: string };

function failureOf(error: unknown): SmtpFailure {
  return error instanceof Error ? error : { message: "" };
}

function untilAborted(signal: AbortSignal) {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

export const checkSmtp: Checker<MailSettingsOf<"smtp">> = async (
  { host, port, security, username, password },
  _request,
  signal,
) => {
  const provider = `the mail server ${host}:${port}`;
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
  });
  try {
    // Connects, encrypts and logs in, then leaves without sending.
    await Promise.race([transport.verify(), untilAborted(signal)]);
  } catch (error) {
    // The server's own words can repeat the login, so they are never shown.
    const { code, responseCode = 0, message } = failureOf(error);
    if (code === "EAUTH" && responseCode >= 500) {
      return [
        refused("password", "The mail server did not accept this login."),
      ];
    }
    if (CERTIFICATE_ERROR.test(message)) {
      return [
        refused(
          "host",
          "The certificate of this mail server is not valid for this name.",
        ),
      ];
    }
    if (code === "ETLS") {
      return [
        refused(
          "security",
          "The mail server did not start an encrypted connection this way. Check the port and the encryption.",
        ),
      ];
    }
    throw new UnreachableError(
      `Could not reach ${provider}. The port and the encryption must match.`,
    );
  } finally {
    transport.close();
  }
  return [
    notChecked(
      "Whether the mail server lets you send from your address. That shows with the first email.",
    ),
  ];
};
