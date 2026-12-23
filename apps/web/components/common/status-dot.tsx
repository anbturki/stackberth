import { cn } from "@/lib/utils";

export type DotTone = "ok" | "warn" | "err" | "idle" | "info";

const TONE: Record<DotTone, string> = {
  ok: "bg-[var(--ok)]",
  warn: "bg-[var(--warn)]",
  err: "bg-[var(--err)]",
  idle: "bg-muted-foreground/60",
  info: "bg-[var(--info)]",
};

export function StatusDot({
  tone = "idle",
  className,
}: {
  tone?: DotTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-block h-1.5 w-1.5 rounded-full",
        TONE[tone],
        className,
      )}
      aria-hidden
    />
  );
}
