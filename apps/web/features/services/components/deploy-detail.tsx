"use client";

import {
  BUILD_STEP_STATUS,
  type BuildStep,
  type BuildStepStatus,
  DEPLOY_STATUS,
  DEPLOY_STEP_ORDINAL,
  ENDPOINT_STEP_ORDINAL,
  PIPELINE_STATUS,
  type PipelineStatus,
  RUN_STEP_ORDINAL,
  type ServiceDeploy,
  type ServiceDeployStatus,
} from "@aliturki/stackberth-common/schemas";
import { ExternalLink, Globe } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  STATUS_TONE_BADGE,
  type StatusTone,
} from "@/components/common/status-tone";
import { CompactPageHeader } from "@/components/compact-page-header";
import { Badge } from "@/components/ui/badge";
import { progressPct } from "@/features/builds/components/deploy/deploy-copy";
import { DeployOutcome } from "@/features/builds/components/deploy/deploy-outcome";
import { DeployProgressBar } from "@/features/builds/components/deploy/deploy-progress-bar";
import { DeployTimeline } from "@/features/builds/components/deploy/deploy-timeline";
import { getServiceDeploy } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LiveLog } from "./live-log";

const DEPLOY_STATUS_TONE: Record<ServiceDeployStatus, StatusTone> = {
  [DEPLOY_STATUS.PENDING]: "info",
  [DEPLOY_STATUS.SYNCING]: "info",
  [DEPLOY_STATUS.HEALTHY]: "ok",
  [DEPLOY_STATUS.IDLE]: "idle",
  [DEPLOY_STATUS.DEGRADED]: "warn",
  [DEPLOY_STATUS.FAILED]: "err",
  [DEPLOY_STATUS.SUPERSEDED]: "idle",
};

const DEPLOY_STATUS_LABEL: Record<ServiceDeployStatus, string> = {
  [DEPLOY_STATUS.PENDING]: "Queued",
  [DEPLOY_STATUS.SYNCING]: "Rolling out",
  [DEPLOY_STATUS.HEALTHY]: "Running",
  [DEPLOY_STATUS.IDLE]: "Sleeping",
  [DEPLOY_STATUS.DEGRADED]: "Degraded",
  [DEPLOY_STATUS.FAILED]: "Failed",
  [DEPLOY_STATUS.SUPERSEDED]: "Superseded",
};

// A buildless deploy is exactly the tail of the build pipeline - Deploy (4),
// Run (5), Endpoint (6) - so we drive the SAME timeline the build page uses by
// mapping the deploy status onto those three phases. This is a presentation
// view-model, not persisted build_step rows.
const S = BUILD_STEP_STATUS;
const PHASE_STATUSES: Record<
  ServiceDeployStatus,
  [BuildStepStatus, BuildStepStatus, BuildStepStatus]
> = {
  [DEPLOY_STATUS.PENDING]: [S.RUNNING, S.QUEUED, S.QUEUED],
  [DEPLOY_STATUS.SYNCING]: [S.SUCCEEDED, S.RUNNING, S.QUEUED],
  [DEPLOY_STATUS.HEALTHY]: [S.SUCCEEDED, S.SUCCEEDED, S.SUCCEEDED],
  [DEPLOY_STATUS.IDLE]: [S.SUCCEEDED, S.SUCCEEDED, S.SUCCEEDED],
  [DEPLOY_STATUS.DEGRADED]: [S.SUCCEEDED, S.FAILED, S.QUEUED],
  [DEPLOY_STATUS.FAILED]: [S.FAILED, S.QUEUED, S.QUEUED],
  [DEPLOY_STATUS.SUPERSEDED]: [S.SUCCEEDED, S.SUCCEEDED, S.SUCCEEDED],
};

const DEPLOY_PIPELINE: Record<ServiceDeployStatus, PipelineStatus> = {
  [DEPLOY_STATUS.PENDING]: PIPELINE_STATUS.RUNNING,
  [DEPLOY_STATUS.SYNCING]: PIPELINE_STATUS.RUNNING,
  [DEPLOY_STATUS.HEALTHY]: PIPELINE_STATUS.SUCCEEDED,
  [DEPLOY_STATUS.IDLE]: PIPELINE_STATUS.SUCCEEDED,
  [DEPLOY_STATUS.DEGRADED]: PIPELINE_STATUS.FAILED,
  [DEPLOY_STATUS.FAILED]: PIPELINE_STATUS.FAILED,
  [DEPLOY_STATUS.SUPERSEDED]: PIPELINE_STATUS.SUCCEEDED,
};

const PHASES = [
  { ordinal: DEPLOY_STEP_ORDINAL, name: "Deploy" },
  { ordinal: RUN_STEP_ORDINAL, name: "Run" },
  { ordinal: ENDPOINT_STEP_ORDINAL, name: "Endpoint" },
] as const;

// Statuses where the workload is (or is becoming) the current running
// instance, so the service's live logs belong to THIS deploy. A superseded
// or failed historical deploy is not the current instance - hide its logs.
const CURRENT_STATUSES = new Set<ServiceDeployStatus>([
  DEPLOY_STATUS.PENDING,
  DEPLOY_STATUS.SYNCING,
  DEPLOY_STATUS.HEALTHY,
  DEPLOY_STATUS.IDLE,
]);

const TERMINAL_STATUSES = new Set<ServiceDeployStatus>([
  DEPLOY_STATUS.HEALTHY,
  DEPLOY_STATUS.IDLE,
  DEPLOY_STATUS.DEGRADED,
  DEPLOY_STATUS.FAILED,
  DEPLOY_STATUS.SUPERSEDED,
]);

function synthSteps(deploy: ServiceDeploy): BuildStep[] {
  const statuses = PHASE_STATUSES[deploy.status as ServiceDeployStatus];
  return PHASES.map((phase, i) => ({
    id: `${deploy.id}-${phase.ordinal}`,
    buildJobId: deploy.id,
    ordinal: phase.ordinal,
    name: phase.name,
    status: statuses[i],
    startedAt: null,
    finishedAt: null,
    statusMessage: statuses[i] === S.FAILED ? deploy.statusMessage : null,
    logBytes: null,
    createdAt: deploy.createdAt,
  }));
}

function useLiveDeploy(
  serviceId: string,
  deployId: string,
  initial: ServiceDeploy,
): ServiceDeploy {
  const [deploy, setDeploy] = useState<ServiceDeploy>(initial);
  const done = TERMINAL_STATUSES.has(deploy.status as ServiceDeployStatus);
  useEffect(() => {
    if (done) return;
    let cancelled = false;
    const tick = async () => {
      const res = await getServiceDeploy(serviceId, deployId);
      if (cancelled) return;
      if (res.data && "id" in res.data) {
        setDeploy(res.data as unknown as ServiceDeploy);
      }
    };
    const id = setInterval(tick, 2_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [serviceId, deployId, done]);
  return deploy;
}

export function DeployDetail({
  projectSlug,
  serviceSlug,
  serviceId,
  initialDeploy,
  hostname,
  isPublic,
}: {
  projectSlug: string;
  serviceSlug: string;
  serviceId: string;
  initialDeploy: ServiceDeploy;
  hostname: string | null;
  isPublic: boolean;
}) {
  const router = useRouter();
  const deploy = useLiveDeploy(serviceId, initialDeploy.id, initialDeploy);
  const status = deploy.status as ServiceDeployStatus;
  const tone = DEPLOY_STATUS_TONE[status];
  const pipeline = DEPLOY_PIPELINE[status];
  const steps = useMemo(() => synthSteps(deploy), [deploy]);
  const finished =
    pipeline === PIPELINE_STATUS.SUCCEEDED ||
    pipeline === PIPELINE_STATUS.FAILED;
  const activeOrdinal =
    steps.find((s) => s.status === S.RUNNING)?.ordinal ?? null;
  const showLogs = CURRENT_STATUSES.has(status);
  const url = hostname && isPublic ? `https://${hostname}` : null;
  const back = () => router.push(`/${projectSlug}?service=${serviceSlug}`);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <CompactPageHeader
        back={{
          href: `/${projectSlug}?service=${serviceSlug}`,
          label: `Back to ${serviceSlug}`,
        }}
        title={<span className="mono">Deployment</span>}
        meta={[
          <Badge
            key="status"
            variant="outline"
            className={cn("font-medium", STATUS_TONE_BADGE[tone])}
          >
            {DEPLOY_STATUS_LABEL[status]}
          </Badge>,
          <span key="when" suppressHydrationWarning>
            {formatRelativeTime(deploy.createdAt)}
          </span>,
        ]}
      />

      <DeployProgressBar
        pct={progressPct(pipeline, steps)}
        pipeline={pipeline}
      />

      <DeployTimeline
        steps={steps}
        activeOrdinal={finished ? null : activeOrdinal}
      />

      {finished ? (
        <DeployOutcome
          pipeline={pipeline}
          hostname={hostname}
          isPublic={isPublic}
          activeOrdinal={null}
          statusMessage={deploy.statusMessage}
          onDone={back}
          onCancel={back}
        />
      ) : null}

      <div className="card card-pad">
        <div className="kv">
          {url ? (
            <div className="kv-row">
              <span className="kv-k">Address</span>
              <span className="kv-v">
                <a
                  className="inline-flex min-w-0 items-center gap-1"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Globe className="h-3 w-3 shrink-0" />
                  <span className="mono truncate">{hostname}</span>
                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                </a>
              </span>
            </div>
          ) : null}
          <div className="kv-row">
            <span className="kv-k">Image</span>
            <span className="kv-v mono truncate">{deploy.spec.imageRef}</span>
          </div>
          <div className="kv-row">
            <span className="kv-k">Trigger</span>
            <span className="kv-v">{deploy.triggeredBy}</span>
          </div>
          <div className="kv-row">
            <span className="kv-k">Deployed</span>
            <span className="kv-v" suppressHydrationWarning>
              {formatRelativeTime(deploy.createdAt)}
            </span>
          </div>
        </div>
      </div>

      {showLogs ? (
        <LiveLog
          serviceId={serviceId}
          instanceKey={deploy.id}
          title={`Runtime logs · ${serviceSlug}`}
        />
      ) : null}
    </div>
  );
}
