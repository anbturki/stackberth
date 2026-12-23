"use client";

import { Terminal } from "lucide-react";
import { useOperatorOrigin } from "../hooks/use-operator-origin";
import { CollapsibleActionPanel } from "./collapsible-action-panel";

const PANEL_MODES = ["first-time", "repair"] as const;
type PanelMode = (typeof PANEL_MODES)[number];

const TITLE: Record<PanelMode, string> = {
  "first-time": "Install control plane",
  repair: "Repair / re-run control plane",
};

const DESCRIPTION: Record<PanelMode, string> = {
  "first-time":
    "Run on a fresh box. install.sh prints a USER CODE; approve it on this page and the script fetches its own credentials. Status flips to active when handback lands.",
  repair:
    "Re-run install.sh on the existing server. Refreshes the stored kubeconfig + K3s join token (recovers from cert rotation, EC2 stop/start drift, etc). Each re-run burns one Tailscale auth-key.",
};

export function InstallCommandPanel({
  hostId,
  mode,
  flat,
}: {
  hostId: string;
  mode: PanelMode;
  flat?: boolean;
}) {
  const origin = useOperatorOrigin();
  const command = origin
    ? `curl -fsSL ${origin}/i/${hostId} | sudo bash`
    : null;
  return (
    <CollapsibleActionPanel
      title={TITLE[mode]}
      icon={Terminal}
      description={DESCRIPTION[mode]}
      command={command}
      defaultOpen={mode === "first-time"}
      flat={flat}
    />
  );
}
