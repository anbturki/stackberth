import { z } from "zod";

export const PLACEMENTS = ["local", "domain"] as const;
export type Placement = (typeof PLACEMENTS)[number];

export const HTTPS_MODES = ["automatic", "own-proxy"] as const;
export type HttpsMode = (typeof HTTPS_MODES)[number];

export const MAIL_PROVIDERS = ["smtp", "ses", "cloudflare"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

export const SMTP_SECURITY_MODES = ["starttls", "tls", "none"] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY_MODES)[number];
export const SMTP_DEFAULTS = { security: "starttls", port: 587 } as const;

export const INTEGRATIONS = [
  "tailscale",
  "appDomain",
  "builds",
  "github",
  "google",
] as const;
export type Integration = (typeof INTEGRATIONS)[number];

export const CHANGES = ["keep", "off", "set"] as const;
export type Change = (typeof CHANGES)[number];

const text = z.string({
  error: ({ input }) => (input === undefined ? "Required" : undefined),
});
// The .env file wraps each value in single quotes, which cannot hold these.
// Compose reads a backslash before the closing quote as part of the value.
const value = text
  .trim()
  .min(1, "Required")
  .regex(/^[^'\r\n]*$/, "Cannot contain quotes or line breaks")
  .regex(/[^\\]$/, "Cannot end with a backslash");

const SECRET = { secret: true } as const;

export function isSecret(schema: z.ZodType): boolean {
  return schema.meta()?.secret === true;
}

const port = z.coerce
  .number("Enter a port number")
  .int("Enter a port number")
  .min(1, "Enter a port from 1 to 65535")
  .max(65535, "Enter a port from 1 to 65535");
const hostname = value.regex(
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/,
  "Enter a domain such as cloud.example.com",
);
const url = value.pipe(
  z.url({ protocol: /^https?$/, error: "Enter a full https:// address" }),
);
const key = value.regex(
  /^[\x21-\x7e]+$/,
  "Copy it again: it holds a character that keys never have",
);
const awsRegion = value.regex(
  /^[a-z]{2}(-[a-z]+)+-\d+$/,
  "Enter a region such as eu-west-1",
);
const cloudflareId = value.regex(
  /^[0-9a-f]{32}$/,
  "Enter the ID of 32 letters and digits",
);
const storageRegion = value.regex(
  /^[a-z0-9-]+$/,
  "Enter a region such as eu-west-1, or auto",
);
const mailHost = value
  .regex(
    /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i,
    "Enter a server name such as smtp.example.com",
  )
  .refine(
    (host) => !/^(localhost$|127\.)/i.test(host),
    "Stackberth runs in a container, where this address means the container itself. Enter an address that other machines can use.",
  );
const imageSource = value.regex(
  /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d+)?(\/[a-z0-9]+([._-]+[a-z0-9]+)*)*$/,
  "Enter a registry and path such as registry.example.com/mirror",
);
const email = text.trim().pipe(z.email("Enter an email address"));

export const APP_DEFAULTS = {
  port: 3600,
  name: "Stackberth",
  imageSource: "ghcr.io/anbturki",
} as const;

export const appSchema = z.strictObject({
  port,
  name: value.max(60),
  imageSource,
});
export type AppSettings = z.infer<typeof appSchema>;

const sender = { from: email, replyTo: email.optional() };

const smtpSchema = z
  .strictObject({
    provider: z.literal("smtp"),
    ...sender,
    host: mailHost,
    port: port.default(SMTP_DEFAULTS.port),
    security: z.enum(SMTP_SECURITY_MODES).default(SMTP_DEFAULTS.security),
    username: value.optional(),
    password: value.meta(SECRET).optional(),
  })
  .superRefine(({ security, username, password }, context) => {
    const refuse = (field: string, message: string) =>
      context.addIssue({ code: "custom", path: [field], message });
    if (username && !password) refuse("password", "Required with a username");
    if (password && !username) refuse("username", "Required with a password");
    if (username && security === "none") {
      refuse("security", "A password needs an encrypted connection");
    }
  });

export const mailSchema = z.discriminatedUnion(
  "provider",
  [
    smtpSchema,
    z.strictObject({
      provider: z.literal("ses"),
      ...sender,
      region: awsRegion,
      accessKeyId: key,
      secretAccessKey: key.meta(SECRET),
    }),
    z.strictObject({
      provider: z.literal("cloudflare"),
      ...sender,
      accountId: cloudflareId,
      apiToken: key.meta(SECRET),
    }),
  ],
  { error: `Choose one of: ${MAIL_PROVIDERS.join(", ")}` },
);
export type MailSettings = z.infer<typeof mailSchema>;
export type MailSettingsOf<P extends MailProvider> = Extract<
  MailSettings,
  { provider: P }
>;

export const integrationSchemas = {
  tailscale: z.strictObject({
    authKey: value.meta(SECRET),
    oauthClientId: value,
    oauthClientSecret: value.meta(SECRET),
    tailnet: value,
    magicDnsSuffix: hostname,
  }),
  appDomain: z.strictObject({
    zone: hostname,
    zoneId: cloudflareId,
    apiToken: key.meta(SECRET),
    certificateEmail: email,
  }),
  builds: z.strictObject({
    endpoint: url,
    accessKeyId: key,
    secretAccessKey: key.meta(SECRET),
    registryBucket: value,
    sourceBucket: value,
    region: storageRegion.optional(),
  }),
  github: z.strictObject({
    appId: value.regex(/^\d+$/, "Enter the numeric App ID"),
    slug: value,
    clientId: value,
    clientSecret: value.meta(SECRET),
    webhookSecret: value.meta(SECRET),
    privateKey: text
      .trim()
      .regex(
        /^-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END [A-Z ]*PRIVATE KEY-----$/,
        "Paste the whole .pem file",
      )
      .meta(SECRET),
  }),
  google: z.strictObject({ clientId: value, clientSecret: value.meta(SECRET) }),
} as const satisfies Record<Integration, z.ZodObject>;
export type IntegrationSettings = {
  [K in Integration]: z.infer<(typeof integrationSchemas)[K]>;
};

export type IntegrationInput<Settings> =
  { change: "keep" | "off" } | { change: "set"; settings: Settings };

const untouched = z.object({ change: z.enum(["keep", "off"]) });

function changeOf<T extends z.ZodType>(settings: T) {
  return z.discriminatedUnion("change", [
    untouched,
    z.object({ change: z.literal("set"), settings }),
  ]);
}

export const adminSchema = z.strictObject({
  name: text.trim().min(1, "Required").max(100),
  email,
});
const integrationsSchema = z.object({
  tailscale: changeOf(integrationSchemas.tailscale),
  appDomain: changeOf(integrationSchemas.appDomain),
  builds: changeOf(integrationSchemas.builds),
  github: changeOf(integrationSchemas.github),
  google: changeOf(integrationSchemas.google),
});

export const placementSchema = z.discriminatedUnion("placement", [
  z.strictObject({ placement: z.literal("local") }),
  z.strictObject({
    placement: z.literal("domain"),
    domain: hostname,
    https: z.enum(HTTPS_MODES),
  }),
]);

export const setupSchema = z.object({
  app: appSchema,
  site: placementSchema,
  admin: adminSchema,
  mail: changeOf(mailSchema),
  integrations: integrationsSchema,
});
export type SetupInput = z.infer<typeof setupSchema>;

export const CHECK_TARGETS = ["mail", ...INTEGRATIONS] as const;
export type CheckTarget = (typeof CHECK_TARGETS)[number];

export const CHECK_KINDS = [
  "accepted",
  "refused",
  "unreachable",
  "not-checked",
] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export type CheckResult<Field extends string = string> =
  | { kind: "accepted"; region?: string }
  | { kind: "refused"; field: Field; message: string }
  | { kind: "unreachable"; message: string }
  | { kind: "not-checked"; message: string };
export type CheckReport = {
  target: CheckTarget;
  results: readonly CheckResult[];
};

export function blocksInstall(
  { target, results }: CheckReport,
  continueWithout: readonly CheckTarget[],
): boolean {
  return results.some(
    ({ kind }) =>
      kind === "refused" ||
      (kind === "unreachable" && !continueWithout.includes(target)),
  );
}

export function detectedRegion(
  reports: readonly CheckReport[],
): string | undefined {
  const builds = reports.find(({ target }) => target === "builds");
  for (const result of builds?.results ?? []) {
    if (result.kind === "accepted" && result.region) return result.region;
  }
  return undefined;
}

export const checkSchema = setupSchema.pick({ mail: true, integrations: true });
export type CheckInput = z.infer<typeof checkSchema>;

export const installSchema = setupSchema.extend({
  continueWithout: z.array(z.enum(CHECK_TARGETS)),
});
export type InstallRequest = z.infer<typeof installSchema>;

export type SetupState = {
  version: string;
  installed: boolean;
  adminEmail: string;
  app: AppSettings;
  site: z.infer<typeof placementSchema>;
  mailProvider: MailProvider | null;
  configured: Record<Integration, boolean>;
};

export const INSTALL_STEPS = [
  "configure",
  "download",
  "start",
  "admin",
] as const;
export type InstallStep = (typeof INSTALL_STEPS)[number];

export type SetupEvent =
  | { type: "checked"; reports: readonly CheckReport[] }
  | { type: "step"; step: InstallStep }
  | { type: "output"; line: string }
  | { type: "failed"; message: string }
  | { type: "ready"; url: string }
  | { type: "sign-in-code"; email: string; code: string };
