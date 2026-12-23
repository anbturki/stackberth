import {
  PLAN_CATALOG_KIND,
  type PlanCatalogKind,
} from "@aliturki/stackberth-common/constants";
import type { ResolvedNamespacePlan } from "@aliturki/stackberth-common/schemas";
import { ConflictError } from "../../lib/errors";
import { platformDefaultPlanCatalog } from "./platform-default";
import type { PlanCatalogContext } from "./types";

// Selection edge. platform-default is the only source today. When the reseller
// two-level catalog lands, branch here on whether the tenant has a
// reseller catalog - the reseller adapter composes on top of the platform
// default, so this stays additive.
function resolvePlanCatalogKind(_ctx: PlanCatalogContext): PlanCatalogKind {
  return PLAN_CATALOG_KIND["platform-default"];
}

export function resolvePlanCatalog(
  ctx: PlanCatalogContext,
): ResolvedNamespacePlan {
  const kind = resolvePlanCatalogKind(ctx);
  switch (kind) {
    case PLAN_CATALOG_KIND["platform-default"]:
      return platformDefaultPlanCatalog.resolve(ctx);
    case PLAN_CATALOG_KIND["reseller-catalog"]:
      throw new ConflictError(
        "reseller plan catalog is not yet available",
        "plan_catalog.reseller_unavailable",
      );
    default: {
      const exhaustive: never = kind;
      throw new Error(`unhandled plan catalog kind: ${String(exhaustive)}`);
    }
  }
}

export type { PlanCatalogContext } from "./types";
