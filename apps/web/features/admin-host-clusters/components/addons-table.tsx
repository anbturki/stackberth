"use client";

import {
  ADDON_STATE,
  type HostClusterAddonKind,
  type HostClusterAddonState,
  RECOMMENDED_NO_INPUT_ADDONS,
} from "@aliturki/stackberth-common/constants";
import { Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  installRecommendedAddonsAction,
  uninstallAddonAction,
} from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { useAdminHostClusterAddons } from "@/features/admin-host-clusters/hooks/use-admin-host-cluster-addons";
import { formatRelativeTime } from "@/lib/format";
import { AddonProgress } from "./addon-progress";
import { type AddonCatalogEntry, AddonTiles } from "./addon-tiles";
import { KIND_LABEL, STATE_STYLE } from "./addons-table-labels";

type AddonRow = {
  id: string;
  kind: HostClusterAddonKind;
  state: HostClusterAddonState;
  chartName: string;
  chartVersion: string;
  installedAt: string | null;
  errorMessage: string | null;
  isRequired: boolean;
};

const UNINSTALL_DISABLED_STATES: ReadonlySet<HostClusterAddonState> = new Set([
  ADDON_STATE.installing,
  ADDON_STATE.uninstalling,
]);

export function AddonsTable({ hostClusterId }: { hostClusterId: string }) {
  const query = useAdminHostClusterAddons(hostClusterId);
  const [uninstallTarget, setUninstallTarget] = useState<AddonRow | null>(null);
  const [pending, startTransition] = useTransition();

  const rows: AddonRow[] = (query.data?.rows ?? []) as AddonRow[];
  const catalog = useMemo<readonly AddonCatalogEntry[]>(
    () => (query.data?.catalog ?? []) as AddonCatalogEntry[],
    [query.data?.catalog],
  );
  const installedKinds = useMemo<ReadonlySet<HostClusterAddonKind>>(
    () =>
      new Set(
        rows.filter((r) => r.state !== ADDON_STATE.failed).map((r) => r.kind),
      ),
    [rows],
  );
  const failedRowsWithLogs = rows.filter(
    (r) => r.state === ADDON_STATE.failed && r.errorMessage,
  );
  const inFlightRows = rows.filter(
    (r) =>
      r.state === ADDON_STATE.installing ||
      r.state === ADDON_STATE.uninstalling,
  );

  const recommendedPending = RECOMMENDED_NO_INPUT_ADDONS.filter(
    (k) => !installedKinds.has(k),
  );

  const installRecommended = () => {
    if (recommendedPending.length === 0) return;
    startTransition(async () => {
      const res = await installRecommendedAddonsAction(hostClusterId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(
        `installing ${res.data.installedCount} addon${res.data.installedCount === 1 ? "" : "s"}`,
      );
      query.refetch();
    });
  };

  const confirmUninstall = () => {
    if (!uninstallTarget) return;
    const row = uninstallTarget;
    startTransition(async () => {
      const res = await uninstallAddonAction(hostClusterId, row.id);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`uninstalling ${KIND_LABEL[row.kind] ?? row.kind}`);
      setUninstallTarget(null);
      query.refetch();
    });
  };

  return (
    <>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold">Addons</h2>
        {recommendedPending.length > 0 && (
          <Button
            size="sm"
            variant="default"
            onClick={installRecommended}
            disabled={pending}
          >
            <Sparkles className="mr-1 h-3.5 w-3.5" />
            Install recommended ({recommendedPending.length})
          </Button>
        )}
      </div>

      <p className="text-muted-foreground text-[11.5px]">
        Each addon runs as a Helm Job inside the cluster. Default values are
        sized for single-node clusters.
      </p>

      <AddonTiles
        hostClusterId={hostClusterId}
        catalog={catalog}
        installedKinds={installedKinds}
        onInstalled={() => query.refetch()}
      />

      {rows.length > 0 && (
        <DataTable
          data={rows}
          columns={[
            {
              key: "kind",
              header: "Addon",
              cell: (r) => (
                <span className="font-medium">
                  {KIND_LABEL[r.kind] ?? r.kind}
                </span>
              ),
            },
            {
              key: "state",
              header: "State",
              cell: (r) => (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${STATE_STYLE[r.state] ?? "bg-muted text-muted-foreground"}`}
                >
                  {r.state}
                </span>
              ),
              className: "w-[110px]",
            },
            {
              key: "chart",
              header: "Chart",
              cell: (r) => (
                <span className="font-mono text-[11.5px]">
                  {r.chartName}@{r.chartVersion}
                </span>
              ),
            },
            {
              key: "installed",
              header: "Installed",
              cell: (r) =>
                r.installedAt ? formatRelativeTime(r.installedAt) : "-",
              className: "w-[140px]",
            },
            {
              key: "actions",
              header: "",
              // Required addons are auto-managed and locked; no uninstall action.
              cell: (r) =>
                r.isRequired ? (
                  <span className="text-muted-foreground text-[11px]">
                    Required
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive h-7 w-7"
                    aria-label={`Uninstall ${r.kind}`}
                    disabled={UNINSTALL_DISABLED_STATES.has(r.state)}
                    onClick={() => setUninstallTarget(r)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                ),
              className: "w-[70px] text-right",
            },
          ]}
          getRowKey={(r) => r.id}
        />
      )}

      {inFlightRows.length > 0 && (
        <div className="space-y-3">
          {inFlightRows.map((r) => (
            <div key={r.id} className="border-border/60 rounded-md border p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-[12.5px] font-medium">
                  {KIND_LABEL[r.kind] ?? r.kind}
                </span>
                <span className="text-muted-foreground text-[11px]">
                  {r.state === ADDON_STATE.installing
                    ? "installing"
                    : "uninstalling"}
                </span>
              </div>
              <AddonProgress
                hostClusterId={hostClusterId}
                addonId={r.id}
                phase={
                  r.state === ADDON_STATE.installing ? "install" : "uninstall"
                }
                active
              />
            </div>
          ))}
        </div>
      )}

      {failedRowsWithLogs.length > 0 && (
        <details className="text-[11.5px]">
          <summary className="text-muted-foreground cursor-pointer">
            Show failure logs
          </summary>
          <div className="mt-2 space-y-2">
            {failedRowsWithLogs.map((r) => (
              <div
                key={r.id}
                className="border-destructive/30 bg-destructive/5 rounded border p-2"
              >
                <p className="text-destructive font-mono text-[11px]">
                  {KIND_LABEL[r.kind] ?? r.kind}
                </p>
                <pre className="text-destructive/90 mt-1 whitespace-pre-wrap font-mono text-[10.5px]">
                  {r.errorMessage}
                </pre>
                <details className="mt-2">
                  <summary className="text-muted-foreground cursor-pointer text-[10.5px]">
                    Show stage timeline
                  </summary>
                  <div className="mt-1">
                    <AddonProgress
                      hostClusterId={hostClusterId}
                      addonId={r.id}
                      phase="install"
                      active
                    />
                  </div>
                </details>
              </div>
            ))}
          </div>
        </details>
      )}

      <ConfirmDialog
        open={!!uninstallTarget}
        onOpenChange={(open) => !open && !pending && setUninstallTarget(null)}
        title={
          uninstallTarget
            ? `Uninstall ${KIND_LABEL[uninstallTarget.kind] ?? uninstallTarget.kind}?`
            : "Uninstall addon"
        }
        description={
          uninstallTarget ? (
            <span>
              Deletes every resource carrying{" "}
              <span className="font-mono">
                app.kubernetes.io/instance={uninstallTarget.kind}
              </span>{" "}
              in the target cluster, then drops the namespace. PVs created by
              the addon's StorageClass may persist depending on their reclaim
              policy.
            </span>
          ) : null
        }
        confirmLabel={pending ? "Uninstalling..." : "Uninstall"}
        variant="destructive"
        pending={pending}
        onConfirm={confirmUninstall}
      />
    </>
  );
}
