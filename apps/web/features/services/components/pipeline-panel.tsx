"use client";

import {
  type BuildJob,
  DEPLOY_STATUS,
  type Environment,
  type ServiceDeploy,
} from "@aliturki/stackberth-common/schemas";
import {
  AlertCircle,
  ChevronRight,
  GitBranch,
  Loader2,
  Package,
  RotateCw,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { STATUS_TONE_BADGE } from "@/components/common/status-tone";
import { ErrorState } from "@/components/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { STREAM_STATUS } from "@/hooks/stream-status";
import { usePipelineStream } from "@/hooks/use-pipeline-stream";
import { isTerminalBuildStatus } from "@/lib/build-status";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deployStatusLabel } from "../labels";
import { isUploadSource, UploadSourceLabel } from "../source-ref";
import type { EnrichedService } from "../types";

const RUNTIME_FAILURE_STATES: ReadonlySet<EnrichedService["runtime"]["state"]> =
  new Set(["crashed", "deploy-failed", "build-failed", "build-blocked"]);

type DepTone = "ok" | "err" | "run";

function effectiveStatus(b: BuildJob): string {
  return b.pipelineStatus ?? b.status;
}

function depTone(b: BuildJob): DepTone {
  const s = effectiveStatus(b);
  if (s === "succeeded") return "ok";
  if (s === "failed") return "err";
  return "run";
}

// Image-builder + redeploy services produce a service_deploy with no build, so
// the deployment timeline for them is the deploy itself (a build never exists).
function deployStatusTone(status: ServiceDeploy["status"]): DepTone {
  if (status === DEPLOY_STATUS.HEALTHY) return "ok";
  if (status === DEPLOY_STATUS.FAILED || status === DEPLOY_STATUS.DEGRADED)
    return "err";
  return "run";
}

function buildDuration(b: BuildJob): string | null {
  if (!b.startedAt || !b.finishedAt) return null;
  const ms = new Date(b.finishedAt).getTime() - new Date(b.startedAt).getTime();
  if (ms <= 0) return null;
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${(secs % 60).toString().padStart(2, "0")}s`;
}

function commitLabel(b: BuildJob): string {
  // Upload builds carry no commit/branch; the short build id is the
  // per-version handle (the archive filename is server-only).
  if (isUploadSource(b.sourceKind)) return b.id.slice(0, 7);
  const sha = b.commitSha ? b.commitSha.slice(0, 7) : null;
  const branch = b.branch ?? null;
  if (branch && sha) return `${branch}@${sha}`;
  return sha ?? branch ?? "no commit";
}

function deployTitle(b: BuildJob): string {
  return b.commitMessage ?? b.triggeredBy;
}

function deployAuthor(b: BuildJob): string {
  return b.commitAuthorLogin ?? b.triggeredBy;
}

export function ServicePipelinePanel({
  serviceId,
  projectSlug,
  serviceSlug,
  initialBuilds,
  initialDeploys,
  environments,
  runtime,
}: {
  serviceId: string;
  projectSlug: string;
  serviceSlug: string;
  initialBuilds: BuildJob[];
  initialDeploys: ServiceDeploy[];
  environments: Environment[];
  runtime: EnrichedService["runtime"];
}) {
  const {
    builds: liveBuilds,
    deploys: liveDeploys,
    status,
    retry,
  } = usePipelineStream(serviceId);
  const connecting = status === STREAM_STATUS.CONNECTING;
  const streamErrored = status === STREAM_STATUS.ERROR;
  const builds = useMemo(() => {
    if (liveBuilds.length === 0 && connecting) return initialBuilds;
    const byId = new Map<string, BuildJob>();
    for (const b of initialBuilds) byId.set(b.id, b);
    for (const b of liveBuilds) byId.set(b.id, b);
    return Array.from(byId.values()).sort((a, b) =>
      a.queuedAt < b.queuedAt ? 1 : -1,
    );
  }, [liveBuilds, initialBuilds, connecting]);
  const deploys = useMemo(() => {
    if (liveDeploys.length === 0 && connecting) return initialDeploys;
    const byId = new Map<string, ServiceDeploy>();
    for (const d of initialDeploys) byId.set(d.id, d);
    for (const d of liveDeploys) byId.set(d.id, d);
    return Array.from(byId.values()).sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : -1,
    );
  }, [liveDeploys, initialDeploys, connecting]);
  const activeDeploy =
    deploys.find((d) => d.status === DEPLOY_STATUS.HEALTHY) ?? null;

  const envSlug = useMemo(
    () => new Map(environments.map((e) => [e.id, e.slug])),
    [environments],
  );

  const hrefFor = (id: string) =>
    `/${projectSlug}?service=${serviceSlug}&build=${id}`;
  // Image / redeploy deploys have no build-detail page; their row opens a
  // deployment-detail page (status, rollout, runtime logs) keyed by deploy id.
  const deployHrefFor = (id: string) =>
    `/${projectSlug}?service=${serviceSlug}&deploy=${id}`;

  const inFlight = builds.find((b) => !isTerminalBuildStatus(b.status)) ?? null;
  const latestTerminal =
    builds.find((b) => isTerminalBuildStatus(b.status)) ?? null;
  const activeBuild =
    builds.find((b) => effectiveStatus(b) === "succeeded") ?? null;
  const isLive = runtime.state === "running";
  const isFailing = RUNTIME_FAILURE_STATES.has(runtime.state);
  const failureBuild =
    (latestTerminal && effectiveStatus(latestTerminal) === "failed"
      ? latestTerminal
      : null) ??
    activeBuild ??
    inFlight ??
    builds[0] ??
    null;

  const hasHistory = builds.length > 0 || deploys.length > 0;

  return (
    <div className="flex flex-col gap-[18px]">
      {streamErrored && hasHistory && <StreamRetryBanner onRetry={retry} />}

      {isFailing && (
        <FailingBanner
          message={runtime.message}
          href={failureBuild ? hrefFor(failureBuild.id) : null}
        />
      )}

      {inFlight && (
        <BuildingCard build={inFlight} href={hrefFor(inFlight.id)} />
      )}

      {activeBuild && (
        <ActiveDeploymentCard
          build={activeBuild}
          live={isLive}
          envSlug={envSlug}
          href={hrefFor(activeBuild.id)}
        />
      )}

      <section className="sec">
        <div className="sec-head">
          <span className="sec-title">Recent deployments</span>
          {(builds.length > 0 || deploys.length > 0) && (
            <span className="sec-count">
              {builds.length > 0 ? builds.length : deploys.length}
            </span>
          )}
        </div>
        <RecentDeploymentsList
          builds={builds}
          deploys={deploys}
          streamErrored={streamErrored}
          isLive={isLive}
          activeBuildId={activeBuild?.id ?? null}
          activeDeployId={activeDeploy?.id ?? null}
          envSlug={envSlug}
          hrefFor={hrefFor}
          deployHrefFor={deployHrefFor}
          onRetry={retry}
        />
      </section>
    </div>
  );
}

function RecentDeploymentsList({
  builds,
  deploys,
  streamErrored,
  isLive,
  activeBuildId,
  activeDeployId,
  envSlug,
  hrefFor,
  deployHrefFor,
  onRetry,
}: {
  builds: BuildJob[];
  deploys: ServiceDeploy[];
  streamErrored: boolean;
  isLive: boolean;
  activeBuildId: string | null;
  activeDeployId: string | null;
  envSlug: Map<string, string>;
  hrefFor: (id: string) => string;
  deployHrefFor: (id: string) => string;
  onRetry: () => void;
}) {
  // Source-built services: the build carries the deploy lifecycle (commit,
  // logs, pipeline status), so it is the deployment entry.
  if (builds.length > 0) {
    return (
      <div className="card">
        {builds.slice(0, 20).map((b) => (
          <DeployRow
            key={b.id}
            build={b}
            live={isLive && b.id === activeBuildId}
            envSlug={envSlug}
            href={hrefFor(b.id)}
          />
        ))}
      </div>
    );
  }
  // Image / redeploy services build nothing; the service_deploy row IS the
  // deployment record (no build detail page to link to).
  if (deploys.length > 0) {
    return (
      <div className="card">
        {deploys.slice(0, 20).map((d) => (
          <DeployEntryRow
            key={d.id}
            deploy={d}
            live={isLive && d.id === activeDeployId}
            href={deployHrefFor(d.id)}
          />
        ))}
      </div>
    );
  }
  if (streamErrored) return <StreamErrorEmpty onRetry={onRetry} />;
  return <EmptyDeployments />;
}

function EmptyDeployments() {
  return (
    <div className="card card-pad text-muted-foreground text-center text-[12px]">
      No deployments yet.
    </div>
  );
}

function StreamRetryBanner({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="card card-err card-pad flex items-center gap-2.5">
      <AlertCircle className="text-err size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-err text-[12.5px] font-semibold">
          Live updates interrupted
        </div>
        <div className="text-muted-foreground text-[11.5px]">
          Showing the last known status. Retry to resume live updates.
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RotateCw />
        Retry
      </Button>
    </div>
  );
}

function StreamErrorEmpty({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <ErrorState
        title="Live updates interrupted"
        error={new Error("We could not load your deployment activity.")}
        className="w-full"
      />
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RotateCw />
        Retry
      </Button>
    </div>
  );
}

function FailingBanner({
  message,
  href,
}: {
  message: string | null;
  href: string | null;
}) {
  return (
    <div className="card card-err card-pad flex items-start gap-2.5">
      <AlertCircle className="text-err mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-err text-[12.5px] font-semibold">
          Latest deployment is failing
        </div>
        {message && (
          <div className="text-err mono mt-1 max-h-40 overflow-y-auto text-[11.5px] whitespace-pre-wrap break-all">
            {message}
          </div>
        )}
      </div>
      {href && (
        <Button asChild variant="outline" size="sm">
          <Link href={href}>
            <Terminal />
            Build output
          </Link>
        </Button>
      )}
    </div>
  );
}

function BuildingCard({ build, href }: { build: BuildJob; href: string }) {
  return (
    <div className="card card-pad flex items-center gap-3">
      <Loader2 className="text-warn size-4 shrink-0 animate-spin" />
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-semibold">
          Deployment in progress
        </div>
        <div className="text-muted-foreground text-[11.5px]">
          Building <span className="mono">{commitLabel(build)}</span>
        </div>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href={href}>
          <Terminal />
          View progress
        </Link>
      </Button>
    </div>
  );
}

function ActiveDeploymentCard({
  build,
  live,
  envSlug,
  href,
}: {
  build: BuildJob;
  live: boolean;
  envSlug: Map<string, string>;
  href: string;
}) {
  const dur = buildDuration(build);
  return (
    <section className="sec">
      <div className="sec-head">
        <span className="sec-title">Active deployment</span>
      </div>
      <Link href={href} className="card card-pad card-hover block">
        <div className="mb-3 flex items-center gap-2">
          <span className="text-[13px] font-semibold">
            {deployTitle(build)}
          </span>
          {live && (
            <Badge
              variant="outline"
              className={cn("font-medium", STATUS_TONE_BADGE.ok)}
            >
              live
            </Badge>
          )}
          <EnvTag environmentId={build.environmentId} envSlug={envSlug} />
        </div>
        <div className="kv">
          <div className="kv-row">
            <span className="kv-k">Source</span>
            <span className="kv-v">
              {isUploadSource(build.sourceKind) ? (
                <UploadSourceLabel />
              ) : (
                <span className="mono">{commitLabel(build)}</span>
              )}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-k">Deployed</span>
            <span className="kv-v">
              by {deployAuthor(build)} &middot;{" "}
              <span suppressHydrationWarning>
                {formatRelativeTime(build.finishedAt ?? build.queuedAt)}
              </span>
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-k">Build time</span>
            <span className="kv-v mono">{dur ?? "-"}</span>
          </div>
        </div>
      </Link>
    </section>
  );
}

function DepLed({ inProgress, live }: { inProgress: boolean; live: boolean }) {
  if (inProgress) return <Loader2 className="size-[11px] animate-spin" />;
  if (live) return <span className="dep-pulse" />;
  return null;
}

function DeployRow({
  build,
  live,
  envSlug,
  href,
}: {
  build: BuildJob;
  live: boolean;
  envSlug: Map<string, string>;
  href: string;
}) {
  const tone = depTone(build);
  const building = !isTerminalBuildStatus(build.status);
  const dur = buildDuration(build);
  return (
    <Link href={href} className="srow">
      <span className={cn("dep-led", tone, live && "live")}>
        <DepLed inProgress={building} live={live} />
      </span>
      <div className="sr-main">
        <div className="sr-name">
          <span className="truncate">{deployTitle(build)}</span>
          {live && (
            <Badge
              variant="outline"
              className={cn("font-medium", STATUS_TONE_BADGE.ok)}
            >
              live
            </Badge>
          )}
          <EnvTag environmentId={build.environmentId} envSlug={envSlug} />
        </div>
        <div className="sr-sub">
          {isUploadSource(build.sourceKind) ? (
            <Package className="size-3 shrink-0" />
          ) : (
            <GitBranch className="size-3 shrink-0" />
          )}
          <span className="mono truncate">{commitLabel(build)}</span>
          <span className="sep-dot" />
          <span>by {deployAuthor(build)}</span>
        </div>
      </div>
      <div className="sr-meta">
        {dur && <span className="subtle mono text-[11px]">{dur}</span>}
        <span
          className="subtle min-w-14 text-right text-[11px]"
          suppressHydrationWarning
        >
          {formatRelativeTime(build.finishedAt ?? build.queuedAt)}
        </span>
        <ChevronRight className="faint size-[15px]" />
      </div>
    </Link>
  );
}

// Deploy-backed row for services with no build (image / redeploy). Links to
// the deployment-detail page (?deploy=<id>), since there is no per-build
// detail page as with a source build.
function DeployEntryRow({
  deploy,
  live,
  href,
}: {
  deploy: ServiceDeploy;
  live: boolean;
  href: string;
}) {
  const tone = deployStatusTone(deploy.status);
  const inProgress =
    deploy.status === DEPLOY_STATUS.PENDING ||
    deploy.status === DEPLOY_STATUS.SYNCING;
  return (
    <Link href={href} className="srow">
      <span className={cn("dep-led", tone, live && "live")}>
        <DepLed inProgress={inProgress} live={live} />
      </span>
      <div className="sr-main">
        <div className="sr-name">
          <span className="truncate">
            {deploy.commitMessage ?? deploy.triggeredBy}
          </span>
          {live && (
            <Badge
              variant="outline"
              className={cn("font-medium", STATUS_TONE_BADGE.ok)}
            >
              live
            </Badge>
          )}
        </div>
        <div className="sr-sub">
          <Package className="size-3 shrink-0" />
          <span className="truncate">{deployStatusLabel(deploy.status)}</span>
          <span className="sep-dot" />
          <span>via {deploy.triggeredBy}</span>
        </div>
      </div>
      <div className="sr-meta">
        <span
          className="subtle min-w-14 text-right text-[11px]"
          suppressHydrationWarning
        >
          {formatRelativeTime(deploy.createdAt)}
        </span>
        <ChevronRight className="faint size-[15px]" />
      </div>
    </Link>
  );
}

function EnvTag({
  environmentId,
  envSlug,
}: {
  environmentId: string;
  envSlug: Map<string, string>;
}) {
  const slug = envSlug.get(environmentId);
  if (!slug) return null;
  return <span className={cn("env-tag", `env-${slug}`)}>{slug}</span>;
}
