import {
  Code2,
  Globe,
  type LucideIcon,
  Rocket,
  Settings,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";

// `standalone` sections are their own route (`/<projectSlug>/<id>`) rather
// than a `?tab=` view of the app detail page - they need the full viewport,
// so they render outside the rail's centered container.
export const APP_SECTIONS = [
  { id: "deployments", label: "Deployments", icon: Rocket, standalone: false },
  { id: "source", label: "Source", icon: Code2, standalone: true },
  { id: "logs", label: "Logs", icon: Terminal, standalone: false },
  {
    id: "variables",
    label: "Variables",
    icon: SlidersHorizontal,
    standalone: false,
  },
  { id: "domains", label: "Domains", icon: Globe, standalone: false },
  { id: "settings", label: "Settings", icon: Settings, standalone: false },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  icon: LucideIcon;
  standalone: boolean;
}>;

export type AppSection = (typeof APP_SECTIONS)[number];
export type AppSectionId = AppSection["id"];

type StandaloneSection = Extract<AppSection, { standalone: true }>;

// The subset addressable as `?tab=` on the app detail page.
export type AppTabId = Exclude<AppSectionId, StandaloneSection["id"]>;

export const APP_TAB_IDS: readonly AppTabId[] = APP_SECTIONS.filter(
  (s): s is Extract<AppSection, { standalone: false }> => !s.standalone,
).map((s) => s.id);

export const DEFAULT_APP_SECTION: AppTabId = "deployments";
