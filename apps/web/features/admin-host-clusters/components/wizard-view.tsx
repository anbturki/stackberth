"use client";

import type { HostClusterBootstrapState } from "@aliturki/stackberth-common/constants";
import type { ClusterNode } from "@aliturki/stackberth-common/schemas";
import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileDown,
  KeyRound,
  Lock,
  type LucideIcon,
  Plus,
  Server,
  ServerCog,
  Terminal,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { formatRelativeTime } from "@/lib/format";
import { hostClustersApi, hostClustersKeys } from "../api";
import { BootstrapButton } from "./bootstrap-button";
import { InstallCommandPanel } from "./install-command-panel";
import { JoinCommandPanel } from "./join-command-panel";
import { JoinCredentialsPanel } from "./join-credentials-panel";

type StepStatus = "done" | "active" | "pending" | "failed";

type ClusterRow = {
  id: string;
  slug: string;
  provider: string;
  bootstrapState: string;
  bootstrapError: string | null;
  kubeconfigAttachedAt: string | null;
  apiserverReachMode: string;
  tailscaleTag: string;
};

const STALE_THRESHOLD_MS = 5 * 60_000;
const POLL_MS = 5_000;

function isStale(lastSeenAt: string | null | undefined): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() > STALE_THRESHOLD_MS;
}

function nodeReady(node: ClusterNode): boolean {
  return node.joinState === "ready" && !isStale(node.lastSeenAt);
}

export function WizardView({
  hostClusterId,
  initialCluster,
  initialNodes,
}: {
  hostClusterId: string;
  initialCluster: ClusterRow;
  initialNodes: ClusterNode[];
}) {
  const cluster = useQuery({
    queryKey: hostClustersKeys.byId(hostClusterId),
    queryFn: () => hostClustersApi.byId(hostClusterId),
    initialData: initialCluster,
    refetchInterval: POLL_MS,
  });
  const nodes = useQuery({
    queryKey: hostClustersKeys.nodes(hostClusterId),
    queryFn: () => hostClustersApi.nodes(hostClusterId),
    initialData: initialNodes,
    refetchInterval: POLL_MS,
  });

  const c = (cluster.data ?? initialCluster) as ClusterRow;
  const ns = (nodes.data ?? initialNodes) as ClusterNode[];
  const controlPlaneComplete = isControlPlaneComplete(c, ns);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ControlPlaneCard cluster={c} nodes={ns} />
      <WorkersCard cluster={c} nodes={ns} unlocked={controlPlaneComplete} />
    </div>
  );
}

function isControlPlaneComplete(
  cluster: ClusterRow,
  nodes: ClusterNode[],
): boolean {
  const state = cluster.bootstrapState as HostClusterBootstrapState;
  const serverNode = nodes.find((n) => n.role === "server");
  return (
    (state === "ready" || state === "active") &&
    !!serverNode &&
    !!cluster.kubeconfigAttachedAt &&
    nodeReady(serverNode)
  );
}

type StepDef = {
  key: string;
  icon: LucideIcon;
  title: string;
  subtitle: ReactNode;
  status: StepStatus;
  action?: ReactNode;
};

function ControlPlaneCard({
  cluster,
  nodes,
}: {
  cluster: ClusterRow;
  nodes: ClusterNode[];
}) {
  const state = cluster.bootstrapState as HostClusterBootstrapState;
  const failed = state === "failed";
  const serverNode = nodes.find((n) => n.role === "server");
  const hasKubeconfig = !!cluster.kubeconfigAttachedAt;
  const serverReady = serverNode ? nodeReady(serverNode) : false;

  const credsDone = state === "ready" || state === "active";
  const installRan = !!serverNode;
  const handbackDone = hasKubeconfig;
  const nodeReadyDone = serverReady;

  // Both modes issue the node join tag: every node joins the tailnet for
  // node-to-node addressing (k3s node-ip) regardless of how the CONSOLE reaches
  // the apiserver. Only the second credential differs - tailscale-proxy issues
  // the operator OAuth client, cf-tunnel-access provisions the tunnel + Access
  // edge instead and never installs the operator.
  const tunnelReach = cluster.apiserverReachMode === "cf-tunnel-access";
  const credsSubtitleDone = tunnelReach
    ? "Node join tag + tunnel access issued"
    : "Node join tag + operator OAuth issued";
  const credsSubtitlePending = tunnelReach
    ? "Generate node join tag + Cloudflare tunnel access"
    : "Generate node join tag + operator OAuth";

  const allDone = credsDone && installRan && handbackDone && nodeReadyDone;
  const doneCount = [credsDone, installRan, handbackDone, nodeReadyDone].filter(
    Boolean,
  ).length;

  const steps: StepDef[] = [
    {
      key: "creds",
      icon: KeyRound,
      title: "Bootstrap credentials",
      subtitle: failed
        ? (cluster.bootstrapError ?? "bootstrap failed")
        : credsDone
          ? credsSubtitleDone
          : credsSubtitlePending,
      status: failed ? "failed" : credsDone ? "done" : "active",
      action:
        failed || state === "pending" ? (
          <BootstrapButton
            clusterId={cluster.id}
            clusterSlug={cluster.slug}
            label={failed ? "Retry" : "Issue credentials"}
            variant={failed ? "destructive" : "primary"}
          />
        ) : credsDone ? (
          <JoinCredentialsPanel
            clusterId={cluster.id}
            tailscaleTag={cluster.tailscaleTag}
          />
        ) : null,
    },
    {
      key: "install",
      icon: Terminal,
      title: installRan ? "install.sh" : "Run install.sh",
      subtitle: installRan
        ? `Registered ${serverNode?.hostname ?? "server"}`
        : credsDone
          ? "Paste command on the server"
          : "Waiting on credentials",
      status: installRan ? "done" : credsDone ? "active" : "pending",
      action: credsDone ? (
        <InstallCommandPanel
          hostId={cluster.id}
          mode={installRan ? "repair" : "first-time"}
          flat
        />
      ) : null,
    },
    {
      key: "handback",
      icon: FileDown,
      title: "Kubeconfig handback",
      subtitle: handbackDone
        ? `Attached ${formatRelativeTime(cluster.kubeconfigAttachedAt as string)}`
        : installRan
          ? "Automatic once K3s is up"
          : "Waiting on install.sh",
      status: handbackDone ? "done" : installRan ? "active" : "pending",
    },
    {
      key: "ready",
      icon: Server,
      title: "Server node Ready",
      subtitle: serverNode
        ? serverReady
          ? (serverNode.k3sNodeName ?? serverNode.hostname)
          : isStale(serverNode.lastSeenAt)
            ? "Stale: lost touch with apiserver"
            : `kubelet: ${serverNode.joinState}`
        : "Waiting for node row",
      status: nodeReadyDone ? "done" : handbackDone ? "active" : "pending",
    },
  ];

  return (
    <Card
      icon={ServerCog}
      title="Control plane"
      progress={`${doneCount}/${steps.length}`}
      complete={allDone}
      collapsibleWhenComplete
    >
      <StepList steps={steps} />
    </Card>
  );
}

function WorkersCard({
  cluster,
  nodes,
  unlocked,
}: {
  cluster: ClusterRow;
  nodes: ClusterNode[];
  unlocked: boolean;
}) {
  const agents = nodes.filter((n) => n.role === "agent");
  const readyCount = agents.filter(nodeReady).length;
  const [showJoin, setShowJoin] = useState(agents.length === 0);

  return (
    <Card
      icon={Boxes}
      title="Workers"
      locked={!unlocked}
      progress={unlocked ? `${readyCount}/${agents.length || "0"}` : undefined}
      complete={false}
    >
      {!unlocked ? (
        <div className="py-3" aria-hidden />
      ) : (
        <div className="divide-border/60 -mx-3 divide-y">
          {agents.map((n) => {
            const stale = isStale(n.lastSeenAt);
            const status: StepStatus = stale
              ? "failed"
              : n.joinState === "ready"
                ? "done"
                : n.joinState === "joining"
                  ? "active"
                  : "failed";
            return (
              <Row
                key={n.id}
                icon={Cpu}
                title={n.hostname}
                subtitle={n.k3sNodeName ?? "joining..."}
                status={status}
                statusLabel={stale ? "stale" : n.joinState}
                monoTitle
              />
            );
          })}
          <Row
            icon={Plus}
            title="Add a worker"
            subtitle="Paste join.sh on the new node"
            status="active"
            expandable
            expanded={showJoin}
            onToggle={() => setShowJoin((v) => !v)}
          >
            <JoinCommandPanel hostId={cluster.id} flat />
          </Row>
        </div>
      )}
    </Card>
  );
}

function Card({
  icon: Icon,
  title,
  progress,
  complete,
  locked,
  collapsibleWhenComplete,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  progress?: string;
  complete: boolean;
  locked?: boolean;
  collapsibleWhenComplete?: boolean;
  children: ReactNode;
}) {
  const allowCollapse = !!collapsibleWhenComplete && complete;
  const [open, setOpen] = useState(!allowCollapse);
  const showBody = !allowCollapse || open;

  return (
    <section
      className={`bg-card rounded-lg border ${locked ? "opacity-70" : ""}`}
    >
      <header
        className={`border-border/60 flex items-center justify-between gap-3 px-4 py-2.5 ${
          showBody ? "border-b" : ""
        }`}
      >
        <div className="flex items-center gap-2">
          {Icon ? <Icon className="text-muted-foreground h-3.5 w-3.5" /> : null}
          <h2 className="text-[13px] font-semibold">{title}</h2>
        </div>
        <div className="flex items-center gap-2">
          {locked ? (
            <Lock className="text-muted-foreground h-3.5 w-3.5" />
          ) : complete ? (
            <StatusPill status="done">complete</StatusPill>
          ) : progress ? (
            <span className="text-muted-foreground font-mono text-[11px]">
              {progress}
            </span>
          ) : null}
          {allowCollapse ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="text-muted-foreground hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded"
              aria-label={open ? "Collapse" : "Expand"}
            >
              {open ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}
        </div>
      </header>
      {showBody ? <div className="px-3 py-1">{children}</div> : null}
    </section>
  );
}

function StepList({ steps }: { steps: StepDef[] }) {
  return (
    <ol className="divide-border/60 -mx-3 divide-y">
      {steps.map((step) => (
        <Row
          key={step.key}
          icon={step.icon}
          title={step.title}
          subtitle={step.subtitle}
          status={step.status}
          expandable={!!step.action && step.status !== "pending"}
          defaultExpanded={
            !!step.action &&
            (step.status === "active" || step.status === "failed")
          }
        >
          {step.action}
        </Row>
      ))}
    </ol>
  );
}

function Row({
  icon: Icon,
  title,
  subtitle,
  status,
  statusLabel,
  monoTitle,
  expandable,
  defaultExpanded,
  expanded: expandedProp,
  onToggle,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  status: StepStatus;
  statusLabel?: string;
  monoTitle?: boolean;
  expandable?: boolean;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(!!defaultExpanded);
  const open = expandedProp ?? localOpen;
  const toggle = onToggle ?? (() => setLocalOpen((v) => !v));
  const canExpand = expandable && !!children;

  return (
    <li className="px-3">
      <div className="flex items-center gap-3 py-2">
        <IconBadge icon={Icon} status={status} />
        <div className="min-w-0 flex-1">
          <p
            className={`text-[12.5px] leading-tight font-medium ${
              status === "pending" ? "text-muted-foreground" : ""
            } ${monoTitle ? "font-mono" : ""}`}
          >
            {title}
          </p>
          {subtitle ? (
            <p className="text-muted-foreground mt-0.5 truncate text-[11px]">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex w-[68px] shrink-0 justify-end">
          <StatusPill status={status}>{statusLabel ?? status}</StatusPill>
        </div>
        <div className="-mr-1 flex w-6 shrink-0 justify-center">
          {canExpand ? (
            <button
              type="button"
              onClick={toggle}
              className="text-muted-foreground hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded"
              aria-label={open ? "Collapse" : "Expand"}
            >
              {open ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}
        </div>
      </div>
      {canExpand && open ? <div className="pb-3 pl-9">{children}</div> : null}
    </li>
  );
}

const ICON_STYLE: Record<StepStatus, string> = {
  done: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  active: "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  failed: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400",
  pending: "border-border bg-muted text-muted-foreground",
};

function IconBadge({
  icon: Icon,
  status,
}: {
  icon: LucideIcon;
  status: StepStatus;
}) {
  return (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${ICON_STYLE[status]}`}
    >
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

const PILL_STYLE: Record<StepStatus, string> = {
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  active: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  failed: "bg-red-500/15 text-red-700 dark:text-red-300",
  pending: "bg-muted text-muted-foreground",
};

function StatusPill({
  status,
  children,
}: {
  status: StepStatus;
  children: ReactNode;
}) {
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] tracking-wide uppercase ${PILL_STYLE[status]}`}
    >
      {children}
    </span>
  );
}
