import type { ServiceCustomDomainStatus } from "@aliturki/stackberth-common/constants";
import {
  STATUS_TONE_BADGE,
  type StatusTone,
} from "@/components/common/status-tone";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CUSTOM_DOMAIN_STATUS_META } from "../labels";

export function CustomDomainStatusPill({
  status,
}: {
  status: ServiceCustomDomainStatus;
}) {
  const meta = CUSTOM_DOMAIN_STATUS_META[status];
  const tone: StatusTone = meta.tone;
  return (
    <Badge
      variant="outline"
      className={cn("font-medium", STATUS_TONE_BADGE[tone])}
    >
      {meta.label}
    </Badge>
  );
}
