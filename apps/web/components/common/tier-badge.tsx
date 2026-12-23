import {
  CLUSTER_TIER,
  type ClusterTier,
} from "@aliturki/stackberth-common/schemas";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TIER_CLASSES: Record<ClusterTier, string> = {
  [CLUSTER_TIER.HOBBY]: "border-border bg-muted text-muted-foreground",
  [CLUSTER_TIER.PRO]:
    "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  [CLUSTER_TIER.DEDICATED]:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export function TierBadge({ tier }: { tier: ClusterTier }) {
  return (
    <Badge variant="outline" className={cn("font-normal", TIER_CLASSES[tier])}>
      {tier}
    </Badge>
  );
}
