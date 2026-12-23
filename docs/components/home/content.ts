import { docsRoute, gitConfig } from "@/lib/shared";

export const REPOSITORY_URL = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;
export const LICENCE_URL = `${REPOSITORY_URL}/blob/${gitConfig.branch}/LICENSE`;

export const DOCS = {
  start: `${docsRoute}/get-started`,
  introduction: docsRoute,
  clusters: `${docsRoute}/clusters`,
  databases: `${docsRoute}/databases`,
  security: `${docsRoute}/security`,
  selfHost: `${docsRoute}/self-host`,
} as const;

export const RUNNERS = ["npx", "bunx"] as const;
export type Runner = (typeof RUNNERS)[number];

export const CONTAINER_COLORS = [
  "red",
  "teal",
  "violet",
  "brown",
  "navy",
] as const;
export type ContainerColor = (typeof CONTAINER_COLORS)[number];

export const PLACEMENTS = ["local", "domain"] as const;
export type Placement = (typeof PLACEMENTS)[number];

type PlacementStory = {
  label: string;
  questions: readonly string[];
  answer: string;
  signIn: string;
};

export const PLACEMENT_STORY: Record<Placement, PlacementStory> = {
  local: {
    label: "Just this computer",
    questions: ["Your name and email"],
    answer:
      "This is a trial of the console. To run apps, choose a domain and connect a server.",
    signIn: "No email is sent. The code appears on the setup page.",
  },
  domain: {
    label: "A domain",
    questions: [
      "Your domain and HTTPS",
      "Your name and email",
      "Your email provider",
      "Connections, all optional",
    ],
    answer:
      "Connections are Tailscale, app addresses, build storage, GitHub and Google. You can add them later.",
    signIn: "The code arrives by email, from the provider you chose.",
  },
};

export const INSTALL_STEPS: readonly {
  label: string;
  color: ContainerColor;
}[] = [
  { label: "Write the settings", color: "red" },
  { label: "Download Stackberth", color: "teal" },
  { label: "Start it", color: "violet" },
  { label: "Create your account", color: "brown" },
];

export const COMMANDS: readonly {
  name: string;
  command: string;
  description: string;
  color: ContainerColor;
}[] = [
  {
    name: "status",
    command: "npx stackberth status",
    description: "Show what is running",
    color: "teal",
  },
  {
    name: "logs",
    command: "npx stackberth logs",
    description: "Follow the logs",
    color: "navy",
  },
  {
    name: "code",
    command: "npx stackberth code",
    description: "Show the latest sign-in code of a local trial",
    color: "violet",
  },
  {
    name: "stop",
    command: "npx stackberth stop",
    description: "Stop, and keep the data",
    color: "red",
  },
  {
    name: "start",
    command: "npx stackberth start",
    description: "Start again",
    color: "teal",
  },
  {
    name: "update",
    command: "npx stackberth@latest update",
    description: "Move to the newest version",
    color: "brown",
  },
];

export type CargoItem = {
  title: string;
  detail: string;
  color: ContainerColor;
};

export const CARGO: readonly {
  title: string;
  items: readonly CargoItem[];
}[] = [
  {
    title: "Apps",
    items: [
      {
        title: "GitHub, archive or image",
        detail: "Three ways to bring an app",
        color: "red",
      },
      {
        title: "Dockerfile builds",
        detail: "Run inside your own cluster",
        color: "navy",
      },
      {
        title: "Variables and logs",
        detail: "For every app",
        color: "teal",
      },
    ],
  },
  {
    title: "Data",
    items: [
      {
        title: "Usage and spend caps",
        detail: "Tracked for each workspace",
        color: "brown",
      },
      { title: "Postgres", detail: "Versions 14 to 18", color: "violet" },
      { title: "Valkey", detail: "Next to your apps", color: "red" },
      { title: "Object storage", detail: "On Cloudflare R2", color: "teal" },
    ],
  },
  {
    title: "Traffic",
    items: [
      { title: "Scale to zero", detail: "Or CPU autoscaling", color: "teal" },
      {
        title: "App addresses with TLS",
        detail: "For public apps",
        color: "brown",
      },
      { title: "Custom domains", detail: "Through Cloudflare", color: "navy" },
    ],
  },
  {
    title: "Platform",
    items: [
      {
        title: "MCP server",
        detail: "OAuth sign-in, three access levels",
        color: "violet",
      },
      {
        title: "Tenants",
        detail: "Own cluster, sign-in host and branding",
        color: "red",
      },
      { title: "K3s nodes", detail: "One command per machine", color: "teal" },
    ],
  },
];

export const LIMITS = [
  {
    title: "Version 0.1",
    detail: "Expect breaking changes between releases.",
    link: { label: "Status", href: DOCS.introduction },
  },
  {
    title: "Bring your own servers",
    detail:
      "Apps run on Debian or Ubuntu machines that you own. A trial on your computer shows the console only.",
    link: { label: "Server requirements", href: DOCS.clusters },
  },
  {
    title: "No Postgres backups yet",
    detail:
      "Stackberth does not back up your app databases. Schedule your own pg_dump.",
    link: { label: "Backups", href: DOCS.databases },
  },
  {
    title: "Not virtual machine isolation",
    detail:
      "Workspaces in one tenant share nodes. Do not let anonymous people run code.",
    link: { label: "Security limits", href: DOCS.security },
  },
] as const;
