import { cn } from "@/lib/utils";

// The "Layers" mark on a 24-unit grid: two ink bars hold, the top bar ships
// forward (+4u offset) and carries the accent. Radius 0, flat fills.
const MARK_BODY = [
  { x: 2, y: 15, w: 16, h: 4 },
  { x: 2, y: 10, w: 16, h: 4 },
] as const;
const MARK_SHIP = { x: 6, y: 5, w: 16, h: 4 } as const;

export const LOGO_STATUSES = ["idle", "deploying", "live", "failed"] as const;
export type LogoStatus = (typeof LOGO_STATUSES)[number];

const SHIP_CLASS: Record<LogoStatus, string> = {
  idle: "",
  deploying: "ed-ship--deploying",
  live: "ed-ship--live",
  failed: "",
};

function shipFill(status: LogoStatus, mono: boolean): string {
  if (mono) return "currentColor";
  if (status === "failed")
    return "var(--status-failed-fg, oklch(0.55 0.19 25))";
  return "var(--primary)";
}

// Body is always ink (currentColor); the shipped layer is the accent - or ink
// in the mono cut. The status prop turns the mark into a live lamp for the
// active service in the console.
export function LogoMark({
  className,
  size,
  mono = false,
  status = "idle",
}: {
  className?: string;
  size?: number;
  mono?: boolean;
  status?: LogoStatus;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn("text-foreground", className)}
      role="img"
      aria-label="Stackberth logo"
    >
      {MARK_BODY.map((r) => (
        <rect
          key={r.y}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill="currentColor"
        />
      ))}
      <rect
        className={SHIP_CLASS[status]}
        x={MARK_SHIP.x}
        y={MARK_SHIP.y}
        width={MARK_SHIP.w}
        height={MARK_SHIP.h}
        fill={shipFill(status, mono)}
      />
    </svg>
  );
}

function Wordmark({ size }: { size: number }) {
  return (
    <span
      style={{
        fontFamily: "var(--font-sans)",
        fontWeight: 600,
        fontSize: size,
        letterSpacing: "-0.02em",
        color: "var(--foreground)",
        lineHeight: 1,
      }}
    >
      Stackberth
    </span>
  );
}

type LogoSize = "sm" | "md" | "lg" | "xl";

const sizeMap: Record<LogoSize, { mark: number; word: number; gap: string }> = {
  sm: { mark: 20, word: 15, gap: "gap-2" },
  md: { mark: 28, word: 20, gap: "gap-2.5" },
  lg: { mark: 40, word: 26, gap: "gap-3" },
  xl: { mark: 56, word: 34, gap: "gap-3.5" },
};

export function Logo({
  className,
  size = "md",
  iconOnly = false,
  stacked = false,
}: {
  className?: string;
  size?: LogoSize;
  iconOnly?: boolean;
  stacked?: boolean;
}) {
  const s = sizeMap[size];
  return (
    <div
      className={cn(
        "flex items-center",
        stacked ? "flex-col" : "flex-row",
        s.gap,
        className,
      )}
    >
      <LogoMark size={s.mark} className="shrink-0" />
      {!iconOnly && <Wordmark size={s.word} />}
    </div>
  );
}
