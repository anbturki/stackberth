import { Box, Boxes, Database, type LucideIcon, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export type TileKind = "app" | "postgres" | "valkey" | "storage";

const KIND: Record<TileKind, { icon: LucideIcon; tone: string }> = {
  app: {
    icon: Box,
    tone: "border-primary/20 bg-primary/10 text-primary",
  },
  postgres: {
    icon: Database,
    tone: "border-[var(--info)]/30 bg-[var(--info-bg)] text-[var(--info)]",
  },
  valkey: {
    icon: Zap,
    tone: "border-[var(--err)]/30 bg-[var(--err-bg)] text-[var(--err)]",
  },
  storage: {
    icon: Boxes,
    tone: "border-[var(--warn)]/30 bg-[var(--warn-bg)] text-[var(--warn)]",
  },
};

export function IconTile({
  kind,
  size = 34,
  className,
}: {
  kind: TileKind;
  size?: number;
  className?: string;
}) {
  const { icon: Icon, tone } = KIND[kind];
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md border",
        tone,
        className,
      )}
      style={{ width: size, height: size }}
    >
      <Icon style={{ width: size * 0.45, height: size * 0.45 }} />
    </span>
  );
}
