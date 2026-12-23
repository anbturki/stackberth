import {
  PLAN_CATALOG_KIND,
  type PlanCatalogKind,
} from "@aliturki/stackberth-common/constants";
import type { GrantSet } from "@aliturki/stackberth-common/schemas";
import { ConflictError } from "../../lib/errors";
import { platformDefaultEntitlement } from "./platform-default";
import type { EntitlementContext } from "./types";

// Selection edge. Grants are sourced on the same axis as the plan quota
// (platform tier default vs reseller catalog), so the entitlement source tracks
// the plan-catalog kind. platform-default is the only source today; the reseller
// adapter composes on top of it, keeping this additive.
function resolveEntitlementKind(_ctx: EntitlementContext): PlanCatalogKind {
  return PLAN_CATALOG_KIND["platform-default"];
}

export function resolveEntitlement(ctx: EntitlementContext): GrantSet {
  const kind = resolveEntitlementKind(ctx);
  switch (kind) {
    case PLAN_CATALOG_KIND["platform-default"]:
      return platformDefaultEntitlement.resolveGrants(ctx);
    case PLAN_CATALOG_KIND["reseller-catalog"]:
      throw new ConflictError(
        "reseller entitlements are not yet available",
        "entitlement.reseller_unavailable",
      );
    default: {
      const exhaustive: never = kind;
      throw new Error(`unhandled entitlement kind: ${String(exhaustive)}`);
    }
  }
}

export type { EntitlementContext } from "./types";
