import {
  BUILD_JOB_STATUS,
  type BuildJob,
} from "@aliturki/stackberth-common/schemas";
import { GitCommit, RotateCw } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type DotTone, StatusDot } from "@/components/common/status-dot";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { Badge } from "@/components/ui/badge";
import {
  getProjectBySlug,
  listServiceBuilds,
  listServices,
} from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/format";

type Row = { build: BuildJob; serviceSlug: string };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DeploymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: SearchParams;
}) {
  const { projectSlug } = await params;
  const sp = await searchParams;
  const envFilter = typeof sp.env === "string" ? sp.env : null;
  const reqHeaders = await headers();

  const projectRes = await getProjectBySlug(projectSlug, {
    headers: reqHeaders,
  });
  if (projectRes.error || !projectRes.data || !("project" in projectRes.data)) {
    notFound();
  }
  const project = projectRes.data.project;

  const svcRes = await listServices(
    { projectId: project.id },
    { headers: reqHeaders },
  );
  const services = Array.isArray(svcRes.data) ? svcRes.data : [];

  const allRows = await loadBuilds(services, reqHeaders);
  const rows = envFilter
    ? allRows.filter((r) => r.build.environmentId === envFilter)
    : allRows;
  rows.sort(
    (a, b) =>
      new Date(b.build.queuedAt).getTime() -
      new Date(a.build.queuedAt).getTime(),
  );

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={RotateCw}
        title="Deployments"
        description="Every build across the services in this project."
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={RotateCw}
          title="No deployments yet"
          description="Push to a connected branch or trigger a build from a service to see history here."
        />
      ) : (
        <div className="bg-card overflow-hidden rounded-lg border">
          {rows.map(({ build, serviceSlug }) => (
            <DeploymentRow
              key={build.id}
              build={build}
              serviceSlug={serviceSlug}
              projectSlug={project.slug}
            />
          ))}
        </div>
      )}
    </div>
  );
}

async function loadBuilds(
  services: Array<{ id: string; slug: string }>,
  reqHeaders: Headers,
): Promise<Row[]> {
  const results: Row[] = [];
  for (const svc of services) {
    const r = await listServiceBuilds(svc.id, { headers: reqHeaders });
    if (Array.isArray(r.data)) {
      for (const build of r.data) {
        results.push({ build: build as BuildJob, serviceSlug: svc.slug });
      }
    }
  }
  return results;
}

function DeploymentRow({
  build,
  serviceSlug,
  projectSlug,
}: {
  build: BuildJob;
  serviceSlug: string;
  projectSlug: string;
}) {
  const href = `/${projectSlug}?service=${serviceSlug}&build=${build.id}`;
  const effective = build.pipelineStatus ?? build.status;
  return (
    <Link
      href={href}
      className="hover:bg-secondary/60 border-border/60 group flex items-center gap-3 border-b px-3.5 py-2.5 transition-colors last:border-b-0"
    >
      <StatusDot tone={statusTone(effective)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <span className="font-mono">{serviceSlug}</span>
          <span className="text-muted-foreground text-[11px]">on</span>
          <span className="text-muted-foreground font-mono text-[11px]">
            {build.branch}
          </span>
        </div>
        <div className="text-muted-foreground mt-0.5 flex items-center gap-2 text-[11.5px]">
          <GitCommit className="h-3 w-3" />
          <span className="font-mono">
            {build.commitSha ? build.commitSha.slice(0, 7) : "upload"}
          </span>
          {build.commitMessage && (
            <span className="truncate">{build.commitMessage}</span>
          )}
        </div>
      </div>
      <span className="text-muted-foreground text-[11px]">
        {formatRelativeTime(build.queuedAt)}
      </span>
      <Badge variant={statusVariant(effective)} className="text-[10px]">
        {effective}
      </Badge>
    </Link>
  );
}

// pipelineStatus rolls up build_job + step statuses so a row where the
// build phase succeeded but a downstream step (deploy, smoke) failed
// shows "failed", matching what the service detail's pipeline list shows.
// Falling back to the raw status keeps older rows without steps working.
function statusTone(status: string): DotTone {
  if (status === BUILD_JOB_STATUS.SUCCEEDED || status === "succeeded")
    return "ok";
  if (status === BUILD_JOB_STATUS.FAILED || status === "failed") return "err";
  if (status === BUILD_JOB_STATUS.CANCELLED) return "idle";
  return "warn";
}

function statusVariant(
  status: string,
): "default" | "secondary" | "destructive" | "outline" {
  if (status === BUILD_JOB_STATUS.SUCCEEDED || status === "succeeded")
    return "default";
  if (status === BUILD_JOB_STATUS.FAILED || status === "failed")
    return "destructive";
  return "secondary";
}
