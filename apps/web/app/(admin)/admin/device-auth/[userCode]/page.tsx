import type {
  PreflightCheck,
  PreflightCheckStatus,
} from "@aliturki/stackberth-common/schemas";
import { Cpu } from "lucide-react";
import { headers } from "next/headers";
import { PageHeader } from "@/components/page/page-header";
import { getAdminDeviceAuthByCode } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";
import { DecisionButtons } from "./decision-buttons";

const STATUS_STYLES: Record<PreflightCheckStatus, string> = {
  ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  fail: "bg-destructive/15 text-destructive",
};
const STATUS_GLYPHS: Record<PreflightCheckStatus, string> = {
  ok: "✓",
  warn: "!",
  fail: "✗",
};

function PreflightSummary({ checks }: { checks: PreflightCheck[] | null }) {
  if (!checks || checks.length === 0) return null;
  const warns = checks.filter((c) => c.status === "warn").length;
  const fails = checks.filter((c) => c.status === "fail").length;
  const attention = warns + fails > 0;
  return (
    <section className="mt-4 rounded border bg-card p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[12px] font-semibold">Preflight from the box</h3>
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
            attention
              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
          }`}
        >
          {attention ? `${fails} fail, ${warns} warn` : `${checks.length} ok`}
        </span>
      </div>
      <ul className="space-y-1">
        {checks.map((c) => (
          <li
            key={`${c.label}:${c.status}`}
            className="flex items-start gap-2 text-[12px]"
          >
            <span
              className={`mt-px inline-flex size-4 shrink-0 items-center justify-center rounded font-mono text-[10px] ${STATUS_STYLES[c.status]}`}
            >
              {STATUS_GLYPHS[c.status]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{c.label}</div>
              {c.detail && (
                <div className="text-muted-foreground text-[11px] leading-snug">
                  {c.detail}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {attention && (
        <p className="text-muted-foreground mt-2 text-[11px]">
          Reported by install.sh / join.sh on the box. Review before approving.
        </p>
      )}
    </section>
  );
}

export default async function DeviceApprovalPage({
  params,
}: {
  params: Promise<{ userCode: string }>;
}) {
  const { userCode } = await params;
  const reqHeaders = await headers();
  const pending = await getAdminDeviceAuthByCode(userCode, {
    headers: reqHeaders,
  });

  if (pending.error) {
    const status = Number(pending.error.status);
    const isNotFound = status === 404;
    const description = isNotFound
      ? `No pending request for code ${userCode}. It may have expired, been approved already, or been denied.`
      : `Could not load device-auth request ${userCode} (HTTP ${status || "?"}).`;
    return (
      <div className="mx-auto w-full max-w-2xl">
        <PageHeader
          icon={Cpu}
          title="Device authorization"
          description={description}
        />
        <p className="text-destructive text-sm">
          {extractApiError(pending.error)}
        </p>
      </div>
    );
  }

  const cluster = pending.data.boundCluster;
  if (!cluster) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <PageHeader
          icon={Cpu}
          title="Device authorization"
          description={`Code ${userCode} has no host cluster bound. install.sh on the box must POST /api/cluster-bootstrap/bind-intent before approval.`}
        />
        <DecisionButtons
          userCode={pending.data.userCode}
          clusterId=""
          approveDisabled
        />
      </div>
    );
  }

  const role = pending.data.requestedRole;
  // Match the server-side gate in device-auth.service.bindIntent:
  //   server -> 'ready' (first-time) or 'active' (refresh re-run)
  //   agent  -> 'active' AND a stored K3s join token (server gate enforces it)
  const state = cluster.bootstrapState;
  const blocked =
    role === "agent"
      ? state !== "active"
      : state !== "ready" && state !== "active";
  const isRefresh = role === "server" && state === "active";
  const title = isRefresh
    ? "Approve cluster repair"
    : role === "agent"
      ? "Approve agent join"
      : "Approve cluster bootstrap";
  const description = isRefresh
    ? "A box is re-running install.sh on an existing server. Approving will refresh the stored kubeconfig + K3s join token."
    : role === "agent"
      ? "A box is asking to join the cluster shown below as an agent (worker) node."
      : "A box is asking to bootstrap as the cluster shown below.";

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader icon={Cpu} title={title} description={description} />
      <dl className="bg-card grid grid-cols-[140px_1fr] gap-y-2 rounded border p-4 text-[13px]">
        <dt className="text-muted-foreground">Role</dt>
        <dd>
          <span className="bg-muted rounded px-1.5 py-0.5 font-mono text-[12px]">
            {role ?? "server"}
          </span>
        </dd>
        <dt className="text-muted-foreground">Cluster</dt>
        <dd>
          <span className="font-mono">{cluster.slug}</span>{" "}
          <span className="text-muted-foreground">- {cluster.displayName}</span>
        </dd>
        <dt className="text-muted-foreground">Provider / region</dt>
        <dd>
          {cluster.provider} / {cluster.region}
        </dd>
        <dt className="text-muted-foreground">Bootstrap state</dt>
        <dd className="font-mono">{cluster.bootstrapState}</dd>
        <dt className="text-muted-foreground">User code</dt>
        <dd className="font-mono">{pending.data.userCode}</dd>
        <dt className="text-muted-foreground">Client</dt>
        <dd>{pending.data.clientId ?? "-"}</dd>
        <dt className="text-muted-foreground">Expires</dt>
        <dd>{formatRelativeTime(pending.data.expiresAt)}</dd>
      </dl>

      {blocked && (
        <p className="text-destructive mt-3 text-[12px]">
          Cluster is in <span className="font-mono">{state}</span> state;
          approval is blocked.{" "}
          {role === "agent"
            ? "The cluster must finish server bootstrap first."
            : "Reset bootstrap on the cluster detail page before re-running install.sh."}
        </p>
      )}

      <PreflightSummary checks={pending.data.preflightSummary ?? null} />

      <p className="text-muted-foreground mt-4 text-[12px]">
        Approving gives the machine that shows this code admin access to the
        console. Approve only if you started the installer yourself and the code
        on its screen matches{" "}
        <span className="font-mono">{pending.data.userCode}</span>.
      </p>

      <DecisionButtons
        userCode={pending.data.userCode}
        clusterId={cluster.id}
        approveDisabled={blocked}
      />
    </div>
  );
}
