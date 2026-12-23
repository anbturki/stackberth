"use client";

import {
  type BuildJob,
  type BuildStep,
  rollupPipelineStatus,
} from "@aliturki/stackberth-common/schemas";
import { useEffect, useState } from "react";
import { getBuild, listBuildSteps } from "@/lib/api-client";
import { isFinished } from "./deploy-copy";

const POLL_MS = 2_000;

// Polls build + steps until the END-TO-END pipeline is terminal. The
// build_job goes terminal (succeeded) once Push lands, but the Deploy +
// Run steps are driven afterwards - so keying on build_job status alone
// freezes the view mid-deploy. rollupPipelineStatus reflects all steps.
export function useDeployPipeline(
  buildId: string,
  initialBuild: BuildJob,
  initialSteps: BuildStep[],
): { build: BuildJob; steps: BuildStep[] } {
  const [build, setBuild] = useState<BuildJob>(initialBuild);
  const [steps, setSteps] = useState<BuildStep[]>(initialSteps);
  const done = isFinished(rollupPipelineStatus(build.status, steps));

  useEffect(() => {
    if (done) return;
    let cancelled = false;
    const tick = async () => {
      const [buildRes, stepsRes] = await Promise.all([
        getBuild(buildId),
        listBuildSteps(buildId),
      ]);
      if (cancelled) return;
      if (buildRes.data && "id" in buildRes.data) {
        setBuild(buildRes.data as unknown as BuildJob);
      }
      if (Array.isArray(stepsRes.data)) {
        setSteps(stepsRes.data as unknown as BuildStep[]);
      }
    };
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [buildId, done]);

  return { build, steps };
}
