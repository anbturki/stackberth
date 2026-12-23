// A compact BI usage ring: the amount used in the center, the ring filled by its
// progress - the limit is never shown, only the usage. `pct` null draws a bare
// track (uncapped/unmetered). Pure SVG, themed via the design tokens.

const R = 44;
const CIRCUMFERENCE = 2 * Math.PI * R;

export type RingTone = "accent" | "warn" | "muted";

const RING_STROKE: Record<RingTone, string> = {
  accent: "var(--primary)",
  warn: "var(--warn)",
  muted: "var(--muted-foreground)",
};

export function UsageRing({
  label,
  value,
  unit,
  pct,
  tone = "accent",
  sub,
}: {
  label: string;
  value: string;
  unit?: string;
  pct: number | null;
  tone?: RingTone;
  sub?: string;
}) {
  const filled =
    pct === null ? 0 : (Math.max(0, Math.min(100, pct)) / 100) * CIRCUMFERENCE;
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <div className="relative aspect-square w-full">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90">
          <title>{`${label} usage`}</title>
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="7"
          />
          {pct !== null ? (
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={RING_STROKE[tone]}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${filled} ${CIRCUMFERENCE}`}
            />
          ) : null}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-semibold text-[13px] leading-none tabular-nums">
          {value}
        </span>
      </div>
      <div className="leading-tight">
        <div className="font-medium text-[12px]">{label}</div>
        <div className="text-[11px] text-muted-foreground">{sub ?? unit}</div>
      </div>
    </div>
  );
}
