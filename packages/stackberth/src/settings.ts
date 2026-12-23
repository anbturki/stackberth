import { z } from "zod";

export const PLACEMENTS = ["local", "domain"] as const;
export type Placement = (typeof PLACEMENTS)[number];

export const HTTPS_MODES = ["automatic", "own-proxy"] as const;
export type HttpsMode = (typeof HTTPS_MODES)[number];

export const MAIL_PROVIDERS = ["ses", "cloudflare"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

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

// The .env file wraps each value in single quotes, which cannot hold these.
const value = z
  .string()
  .trim()
  .min(1, "Required")
  .regex(/^[^'\r\n]*$/, "Cannot contain quotes or line breaks");

const hostname = value.regex(
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/,
  "Enter a domain such as cloud.example.com",
);
const url = value.pipe(
  z.url({ protocol: /^https?$/, error: "Enter a full https:// address" }),
);
const email = z.string().trim().pipe(z.email("Enter an email address"));

export const mailSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("ses"),
    from: email,
    region: value,
    accessKeyId: value,
    secretAccessKey: value,
  }),
  z.object({
    provider: z.literal("cloudflare"),
    from: email,
    accountId: value,
    apiToken: value,
  }),
]);
export type MailSettings = z.infer<typeof mailSchema>;

export const integrationSchemas = {
  tailscale: z.object({
    authKey: value,
    oauthClientId: value,
    oauthClientSecret: value,
    tailnet: value,
    magicDnsSuffix: hostname,
  }),
  appDomain: z.object({
    zone: hostname,
    zoneId: value,
    apiToken: value,
    certificateEmail: email,
  }),
  builds: z.object({
    endpoint: url,
    accessKeyId: value,
    secretAccessKey: value,
    registryBucket: value,
    sourceBucket: value,
  }),
  github: z.object({
    appId: value.regex(/^\d+$/, "Enter the numeric App ID"),
    slug: value,
    clientId: value,
    clientSecret: value,
    webhookSecret: value,
    privateKey: z
      .string()
      .trim()
      .regex(
        /^-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END [A-Z ]*PRIVATE KEY-----$/,
        "Paste the whole .pem file",
      ),
  }),
  google: z.object({ clientId: value, clientSecret: value }),
} as const satisfies Record<Integration, z.ZodObject>;

const untouched = z.object({ change: z.enum(["keep", "off"]) });

function changeOf<T extends z.ZodType>(settings: T) {
  return z.discriminatedUnion("change", [
    untouched,
    z.object({ change: z.literal("set"), settings }),
  ]);
}

export const adminSchema = z.object({
  name: z.string().trim().min(1, "Required").max(100),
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
  z.object({ placement: z.literal("local") }),
  z.object({
    placement: z.literal("domain"),
    domain: hostname,
    https: z.enum(HTTPS_MODES),
  }),
]);

export const setupSchema = z.object({
  site: placementSchema,
  admin: adminSchema,
  mail: z.discriminatedUnion("change", [
    z.object({ change: z.literal("keep") }),
    z.object({ change: z.literal("set"), settings: mailSchema }),
  ]),
  integrations: integrationsSchema,
});
export type SetupInput = z.infer<typeof setupSchema>;

export type SetupState = {
  version: string;
  installed: boolean;
  adminEmail: string;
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
  | { type: "step"; step: InstallStep }
  | { type: "output"; line: string }
  | { type: "failed"; message: string }
  | { type: "ready"; url: string }
  | { type: "sign-in-code"; email: string; code: string };
