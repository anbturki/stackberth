import { Boxes } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";

// Compact grouping chip: which project a service/database belongs to. z-10
// keeps it clickable above the row's stretched navigation overlay.
export function ProjectChip({
  slug,
  displayName,
}: {
  slug: string;
  displayName: string;
}) {
  if (!slug) return null;
  return (
    <Badge variant="outline" asChild className="relative z-10 max-w-[9rem]">
      <Link href={`/${slug}`} title={displayName}>
        <Boxes className="size-3 shrink-0" />
        <span className="truncate">{displayName || slug}</span>
      </Link>
    </Badge>
  );
}
