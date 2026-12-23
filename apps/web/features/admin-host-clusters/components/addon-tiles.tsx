"use client";

import type { HostClusterAddonKind } from "@aliturki/stackberth-common/constants";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { installAddonAction } from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { Button } from "@/components/ui/button";
import { AddonForm, NEEDS_INPUT } from "./addon-forms";
import { KIND_LABEL } from "./addons-table-labels";

const KIND_DESCRIPTION: Record<HostClusterAddonKind, string> = {
  longhorn: "Block storage for PVCs (single-replica defaults).",
  "cert-manager": "ACME certificates + ClusterIssuers (Let's Encrypt).",
  "external-dns": "Reconciles Ingress/Gateway hosts to your DNS provider.",
  velero: "Cluster + PV backups to S3-compatible object storage.",
  "kube-prometheus-stack":
    "Prometheus + Alertmanager + Grafana + kube-state-metrics.",
  metallb: "L2 LoadBalancer Services for bare-metal / non-cloud nodes.",
  "metrics-server":
    "Pod/node CPU + memory metrics (metrics.k8s.io) for HPA autoscaling.",
  zot: "OCI registry (R2-backed) for tenant image builds.",
  "cloudnative-pg": "PostgreSQL operator for managed tenant databases.",
  keda: "Event-driven autoscaler operator. Base for the HTTP add-on.",
  "keda-http":
    "Scale-to-zero for HTTP apps: interceptor holds requests, scales 0 to 1 on demand. Needs KEDA first.",
  "kube-green":
    "Scheduled sleep/wake for idle dev/staging namespaces (nights + weekends).",
};

export type AddonCatalogEntry = {
  kind: HostClusterAddonKind;
  chartName: string;
  chartVersion: string;
  chartRepo: string;
  namespace: string;
};

type Props = {
  hostClusterId: string;
  catalog: readonly AddonCatalogEntry[];
  installedKinds: ReadonlySet<HostClusterAddonKind>;
  onInstalled: () => void;
};

export function AddonTiles({
  hostClusterId,
  catalog,
  installedKinds,
  onInstalled,
}: Props) {
  return (
    <div className="space-y-1.5">
      {catalog.map((entry) => (
        <AddonTile
          key={entry.kind}
          entry={entry}
          installed={installedKinds.has(entry.kind)}
          hostClusterId={hostClusterId}
          onInstalled={onInstalled}
        />
      ))}
    </div>
  );
}

function AddonTile({
  entry,
  installed,
  hostClusterId,
  onInstalled,
}: {
  entry: AddonCatalogEntry;
  installed: boolean;
  hostClusterId: string;
  onInstalled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const needsInput = NEEDS_INPUT.has(entry.kind);

  const run = (valuesOverride?: Record<string, unknown>) =>
    startTransition(async () => {
      const res = await installAddonAction(hostClusterId, {
        kind: entry.kind,
        valuesOverride,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`installing ${KIND_LABEL[entry.kind]}`);
      setOpen(false);
      onInstalled();
    });

  return (
    <div
      className={`rounded-md border ${
        installed
          ? "border-border/40 bg-muted/30"
          : open
            ? "border-primary"
            : "hover:bg-accent/30"
      }`}
    >
      <div className="flex items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-medium">
              {KIND_LABEL[entry.kind]}
            </span>
            <span className="text-muted-foreground font-mono text-[10.5px]">
              {entry.chartName}@{entry.chartVersion}
            </span>
          </div>
          <p className="text-muted-foreground mt-0.5 text-[11.5px]">
            {KIND_DESCRIPTION[entry.kind]}
          </p>
        </div>
        {installed ? (
          <span className="rounded bg-green-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-green-700 dark:text-green-300">
            installed
          </span>
        ) : needsInput ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={() => setOpen((v) => !v)}
            disabled={pending}
          >
            {open ? (
              <ChevronDown className="mr-1 h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="mr-1 h-3.5 w-3.5" />
            )}
            Configure
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            className="h-7"
            onClick={() => run()}
            disabled={pending}
          >
            {pending ? "Installing..." : "Install"}
          </Button>
        )}
      </div>
      {open && needsInput && !installed && (
        <div className="border-border/60 border-t px-3 py-3">
          <AddonForm kind={entry.kind} pending={pending} onSubmit={run} />
        </div>
      )}
    </div>
  );
}
