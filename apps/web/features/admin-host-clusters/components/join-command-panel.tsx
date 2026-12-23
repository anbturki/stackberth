"use client";

import { Plus } from "lucide-react";
import { useOperatorOrigin } from "../hooks/use-operator-origin";
import { CollapsibleActionPanel } from "./collapsible-action-panel";

const DESCRIPTION = (
  <>
    SSH into the new node and paste the line below. join.sh prints a USER CODE;
    approve it on this page (role will show{" "}
    <span className="font-mono">agent</span>) and the box joins as a K3s worker.
  </>
);

export function JoinCommandPanel({
  hostId,
  flat,
}: {
  hostId: string;
  flat?: boolean;
}) {
  const origin = useOperatorOrigin();
  const command = origin
    ? `curl -fsSL ${origin}/j/${hostId} | sudo bash`
    : null;
  return (
    <CollapsibleActionPanel
      title="Add a node (worker)"
      icon={Plus}
      description={DESCRIPTION}
      command={command}
      flat={flat}
    />
  );
}
