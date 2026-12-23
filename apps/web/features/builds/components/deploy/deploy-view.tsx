"use client";

import {
  BUILD_STEP_STATUS,
  type BuildJob,
  type BuildStep,
  rollupPipelineStatus,
} from "@aliturki/stackberth-common/schemas";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { toast } from "sonner";
import { cancelBuild } from "@/lib/api-client";
import { isFinished, progressPct } from "./deploy-copy";
import { DeployHeader } from "./deploy-header";
import { DeployLog } from "./deploy-log";
import { DeployOutcome } from "./deploy-outcome";
import { DeployProgressBar } from "./deploy-progress-bar";
import { DeployTimeline } from "./deploy-timeline";
import { useDeployPipeline } from "./use-deploy-pipeline";

export interface DeployViewProps {
  projectSlug: string;
  serviceSlug: string;
  hostname: string | null;
  isPublic: boolean;
  build: BuildJob;
  steps: BuildStep[];
}

export function DeployView({
  projectSlug,
  serviceSlug,
  hostname,
  isPublic,
  build: initialBuild,
  steps: initialSteps,
}: DeployViewProps) {
  const router = useRouter();
  const { build, steps } = useDeployPipeline(
    initialBuild.id,
    initialBuild,
    initialSteps,
  );
  const pipeline = useMemo(
    () => rollupPipelineStatus(build.status, steps),
    [build.status, steps],
  );
  const finished = isFinished(pipeline);
  const activeOrdinal =
    steps.find((s) => s.status === BUILD_STEP_STATUS.RUNNING)?.ordinal ?? null;

  const backToService = () =>
    router.push(`/${projectSlug}?service=${serviceSlug}`);

  const onCancel = async () => {
    const res = await cancelBuild(build.id);
    toast(res.error ? "Could not cancel the deploy" : "Deploy cancelled");
    backToService();
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <DeployHeader
        serviceSlug={serviceSlug}
        build={build}
        pipeline={pipeline}
        onClose={backToService}
      />
      <DeployProgressBar
        pct={progressPct(pipeline, steps)}
        pipeline={pipeline}
      />
      <DeployTimeline
        steps={steps}
        sourceKind={build.sourceKind}
        activeOrdinal={finished ? null : activeOrdinal}
      />
      <DeployOutcome
        pipeline={pipeline}
        hostname={hostname}
        isPublic={isPublic}
        activeOrdinal={finished ? null : activeOrdinal}
        statusMessage={build.statusMessage}
        onDone={backToService}
        onCancel={onCancel}
      />
      <DeployLog buildId={build.id} streaming={!finished} />
    </div>
  );
}
