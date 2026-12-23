"use client";

import type { ClusterNode } from "@aliturki/stackberth-common/schemas";
import { Trash2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteHostClusterNodeAction } from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { formatRelativeTime } from "@/lib/format";

const ROLE_LABEL: Record<string, string> = {
  server: "Server",
  agent: "Agent",
};

const STATE_STYLE: Record<string, string> = {
  ready: "bg-green-500/15 text-green-700 dark:text-green-300",
  joining: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  notReady: "bg-red-500/15 text-red-700 dark:text-red-300",
  failed: "bg-red-500/15 text-red-700 dark:text-red-300",
};

// kubelet posts node status every ~10s. Anything older than this means the
// informer has lost touch with the apiserver, so the row's joinState is the
// last known value, not the current one.
const STALE_THRESHOLD_MS = 5 * 60_000;

// Time-relative rendering (relative strings + staleness) depends on the wall
// clock, which differs between the SSR pass and client hydration. Gate it on
// `mounted` so the first paint is deterministic (no hydration mismatch).
function isStale(
  lastSeenAt: string | null | undefined,
  mounted: boolean,
): boolean {
  if (!mounted || !lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() > STALE_THRESHOLD_MS;
}

// Deterministic UTC placeholder for the pre-mount paint (server + first client
// render). toISOString is always UTC, so it can't drift across timezones.
function absUtc(value: string | Date): string {
  return `${new Date(value).toISOString().slice(0, 16).replace("T", " ")}Z`;
}

export function NodesTable({
  hostClusterId,
  nodes,
}: {
  hostClusterId: string;
  nodes: ClusterNode[];
}) {
  const [target, setTarget] = useState<ClusterNode | null>(null);
  const [pending, startTransition] = useTransition();
  // null until mounted; the interval re-renders so relative times stay fresh.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const mounted = now !== null;

  if (nodes.length === 0) {
    return (
      <EmptyState
        title="No nodes yet"
        description="The cluster is still bootstrapping. The first node appears once the server hands the kubeconfig back."
      />
    );
  }

  const confirmDelete = () => {
    if (!target) return;
    const node = target;
    startTransition(async () => {
      const res = await deleteHostClusterNodeAction(hostClusterId, node.id);
      if (res.ok) {
        toast.success(`removed ${node.hostname}`);
        setTarget(null);
      } else {
        toast.error(res.message);
      }
    });
  };

  return (
    <>
      <DataTable
        data={nodes}
        columns={[
          {
            key: "role",
            header: "Role",
            cell: (n) => (
              <span className="font-medium">
                {ROLE_LABEL[n.role] ?? n.role}
              </span>
            ),
            className: "w-[80px]",
          },
          {
            key: "hostname",
            header: "Hostname",
            cell: (n) => (
              <span className="font-mono text-[12px]">{n.hostname}</span>
            ),
          },
          {
            key: "state",
            header: "State",
            cell: (n) => {
              const stale = isStale(n.lastSeenAt, mounted);
              const style = stale
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : (STATE_STYLE[n.joinState] ??
                  "bg-muted text-muted-foreground");
              return (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${style}`}
                  title={
                    stale
                      ? `last reported "${n.joinState}" 5+ min ago; cluster may be unreachable`
                      : undefined
                  }
                >
                  {stale ? "stale" : n.joinState}
                </span>
              );
            },
            className: "w-[110px]",
          },
          {
            key: "k3s",
            header: "K3s node name",
            cell: (n) => (
              <span className="text-muted-foreground font-mono text-[11.5px]">
                {n.k3sNodeName ?? "-"}
              </span>
            ),
          },
          {
            key: "joined",
            header: "Joined",
            cell: (n) => {
              if (!n.joinedAt) return "-";
              return mounted
                ? formatRelativeTime(n.joinedAt)
                : absUtc(n.joinedAt);
            },
            className: "w-[140px]",
          },
          {
            key: "seen",
            header: "Last seen",
            cell: (n) => {
              if (!n.lastSeenAt) return "-";
              const stale = isStale(n.lastSeenAt, mounted);
              return (
                <span
                  className={
                    stale ? "text-amber-700 dark:text-amber-400" : undefined
                  }
                  title={
                    stale
                      ? "Stale: informer lost touch with apiserver"
                      : undefined
                  }
                >
                  {mounted
                    ? formatRelativeTime(n.lastSeenAt)
                    : absUtc(n.lastSeenAt)}
                  {stale ? " (stale)" : ""}
                </span>
              );
            },
            className: "w-[160px]",
          },
          {
            key: "actions",
            header: "",
            cell: (n) =>
              n.role === "server" ? null : (
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive h-7 w-7"
                  aria-label={`Remove ${n.hostname}`}
                  onClick={() => setTarget(n)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              ),
            className: "w-[44px] text-right",
          },
        ]}
        getRowKey={(n) => n.id}
      />
      <ConfirmDialog
        open={!!target}
        onOpenChange={(open) => !open && !pending && setTarget(null)}
        title={target ? `Remove ${target.hostname}?` : "Remove node"}
        description={
          target ? (
            <span>
              Best-effort <span className="font-mono">kubectl delete node</span>{" "}
              on{" "}
              <span className="font-mono">
                {target.k3sNodeName ?? target.hostname}
              </span>
              , then drop the row from the console. If the agent process is
              still alive on the box, it will re-register on its next heartbeat;
              destroy the VM or stop the k3s-agent service first to keep it
              gone.
            </span>
          ) : null
        }
        confirmLabel={pending ? "Removing..." : "Remove node"}
        variant="destructive"
        pending={pending}
        onConfirm={confirmDelete}
      />
    </>
  );
}
