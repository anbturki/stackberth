import {
  CLUSTER_STATUS,
  CREDENTIAL_STATUS,
  DEPLOY_STATUS,
} from "@aliturki/stackberth-common/schemas";
import {
  STATUS_TONE_BADGE,
  type StatusTone,
} from "@/components/common/status-tone";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONE_OK = new Set<string>([
  CLUSTER_STATUS.READY,
  DEPLOY_STATUS.HEALTHY,
  CREDENTIAL_STATUS.OK,
]);

const TONE_ERR = new Set<string>([
  CLUSTER_STATUS.FAILED,
  DEPLOY_STATUS.FAILED,
  DEPLOY_STATUS.DEGRADED,
  CREDENTIAL_STATUS.EXPIRED,
  CREDENTIAL_STATUS.INVALID,
]);

const TONE_WARN = new Set<string>([
  CLUSTER_STATUS.PROVISIONING,
  CLUSTER_STATUS.DELETING,
  DEPLOY_STATUS.PENDING,
  DEPLOY_STATUS.SYNCING,
]);

function toneFor(status: string): StatusTone {
  if (TONE_OK.has(status)) return "ok";
  if (TONE_ERR.has(status)) return "err";
  if (TONE_WARN.has(status)) return "warn";
  return "idle";
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("font-normal", STATUS_TONE_BADGE[toneFor(status)])}
    >
      {status}
    </Badge>
  );
}
