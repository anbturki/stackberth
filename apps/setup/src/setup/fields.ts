import type { Integration, MailProvider } from "stackberth/settings";

export type FieldSpec = {
  name: string;
  label: string;
  hint?: string;
  placeholder?: string;
  kind?: "secret" | "multiline";
};

export const ACCOUNT_FIELDS: readonly FieldSpec[] = [
  { name: "name", label: "Your name" },
  {
    name: "email",
    label: "Your email",
    hint: "You sign in with this address. It becomes an administrator.",
    placeholder: "you@example.com",
  },
];

const FROM_FIELD: FieldSpec = {
  name: "from",
  label: "Send from",
  hint: "An address this service allows you to send from.",
  placeholder: "no-reply@example.com",
};

export const MAIL_OPTIONS: Record<
  MailProvider,
  { label: string; description: string; fields: readonly FieldSpec[] }
> = {
  ses: {
    label: "Amazon SES",
    description: "An IAM user that may send email.",
    fields: [
      FROM_FIELD,
      { name: "region", label: "Region", placeholder: "eu-west-1" },
      { name: "accessKeyId", label: "Access key ID" },
      { name: "secretAccessKey", label: "Secret access key", kind: "secret" },
    ],
  },
  cloudflare: {
    label: "Cloudflare Email",
    description: "A domain set up for sending in Cloudflare.",
    fields: [
      FROM_FIELD,
      { name: "accountId", label: "Account ID" },
      { name: "apiToken", label: "API token", kind: "secret" },
    ],
  },
};

export const INTEGRATION_OPTIONS: Record<
  Integration,
  { label: string; description: string; fields: readonly FieldSpec[] }
> = {
  tailscale: {
    label: "Your servers, through Tailscale",
    description: "Needed to add a server and run apps on it.",
    fields: [
      {
        name: "authKey",
        label: "Auth key",
        hint: "Allowed to use the tag stackberth-console.",
        placeholder: "tskey-auth-...",
        kind: "secret",
      },
      { name: "oauthClientId", label: "OAuth client ID" },
      {
        name: "oauthClientSecret",
        label: "OAuth client secret",
        kind: "secret",
      },
      { name: "tailnet", label: "Tailnet name", placeholder: "example.com" },
      {
        name: "magicDnsSuffix",
        label: "Tailnet DNS name",
        placeholder: "tail1234.ts.net",
      },
    ],
  },
  appDomain: {
    label: "App addresses, through Cloudflare",
    description: "Gives every app its own address under your domain.",
    fields: [
      {
        name: "zone",
        label: "Domain for apps",
        placeholder: "apps.example.com",
      },
      { name: "zoneId", label: "Zone ID" },
      { name: "apiToken", label: "API token", kind: "secret" },
      {
        name: "certificateEmail",
        label: "Email for certificate notices",
        placeholder: "ops@example.com",
      },
    ],
  },
  builds: {
    label: "Build storage",
    description:
      "Any S3-compatible storage. Needed to build apps from source code.",
    fields: [
      {
        name: "endpoint",
        label: "Endpoint",
        hint: "Your servers and browsers must be able to reach it.",
        placeholder: "https://s3.example.com",
      },
      { name: "accessKeyId", label: "Access key ID" },
      { name: "secretAccessKey", label: "Secret access key", kind: "secret" },
      { name: "registryBucket", label: "Bucket for built images" },
      { name: "sourceBucket", label: "Bucket for uploaded source code" },
    ],
  },
  github: {
    label: "GitHub",
    description: "Deploy from repositories with your own GitHub App.",
    fields: [
      { name: "appId", label: "App ID", placeholder: "123456" },
      {
        name: "slug",
        label: "App name in its web address",
        placeholder: "my-stackberth",
      },
      { name: "clientId", label: "Client ID" },
      { name: "clientSecret", label: "Client secret", kind: "secret" },
      { name: "webhookSecret", label: "Webhook secret", kind: "secret" },
      {
        name: "privateKey",
        label: "Private key",
        hint: "The contents of the .pem file GitHub gave you.",
        kind: "multiline",
      },
    ],
  },
  google: {
    label: "Google sign-in",
    description: "Adds a Google button next to email codes.",
    fields: [
      { name: "clientId", label: "Client ID" },
      { name: "clientSecret", label: "Client secret", kind: "secret" },
    ],
  },
};
