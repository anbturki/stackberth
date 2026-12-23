import {
  DEPLOY_TARGET_KIND,
  type DeployTargetKind,
} from "@aliturki/stackberth-common/constants";
import { ConflictError } from "../../lib/errors";
import { namespaceDeployTarget } from "./namespace";
import type { DeployTargetContext, ResolvedDeployTarget } from "./types";

// Selection edge. Namespace is the only adapter today. When a paid isolation
// tier lights up the vcluster adapter, branch here on the tier - but the free
// tier must never resolve to vcluster, or a free org incurs the idle vCluster
// control-plane cost the free loop exists to avoid.
function resolveDeployTargetKind(_ctx: DeployTargetContext): DeployTargetKind {
  return DEPLOY_TARGET_KIND.namespace;
}

export async function resolveDeployTarget(
  ctx: DeployTargetContext,
): Promise<ResolvedDeployTarget> {
  const kind = resolveDeployTargetKind(ctx);
  switch (kind) {
    case DEPLOY_TARGET_KIND.namespace:
      return namespaceDeployTarget.resolve(ctx);
    case DEPLOY_TARGET_KIND.vcluster:
      throw new ConflictError(
        "vcluster deploy target is not yet available; enable namespace mode",
        "deploy_target.vcluster_unavailable",
      );
    default: {
      const exhaustive: never = kind;
      throw new Error(`unhandled deploy target kind: ${String(exhaustive)}`);
    }
  }
}

export type {
  DeployTargetContext,
  ResolvedDeployTarget,
} from "./types";
