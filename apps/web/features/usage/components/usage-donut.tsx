// A compact multi-segment donut: one arc per app sized by its share, the
// workspace total in the center, a legend of actual amounts. Usage only, no
// limit. Pure SVG; segments cycle the --chart-* tokens.

const R = 44;
const CIRCUMFERENCE = 2 * Math.PI * R;
const CHART_TOKENS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export type DonutSegment = {
  id: string;
  label: string;
  amount: string;
  pct: number;
};

export function UsageDonut({
  segments,
  centerValue,
  centerUnit,
}: {
  segments: DonutSegment[];
  centerValue: string;
  centerUnit: string;
}) {
  let offset = 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_2fr] items-center gap-4 rounded-md border p-4">
      <div className="relative aspect-square w-full">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90">
          <title>Usage by app</title>
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="8"
          />
          {segments.map((seg, i) => {
            const length = (Math.max(0, seg.pct) / 100) * CIRCUMFERENCE;
            const arc = (
              <circle
                key={seg.id}
                cx="50"
                cy="50"
                r={R}
                fill="none"
                stroke={CHART_TOKENS[i % CHART_TOKENS.length]}
                strokeWidth="8"
                strokeDasharray={`${length} ${CIRCUMFERENCE}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return arc;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="font-semibold text-[13px] tabular-nums">
            {centerValue}
          </span>
          <span className="mt-0.5 text-[9px] text-muted-foreground">
            {centerUnit}
          </span>
        </div>
      </div>
      <ul className="min-w-0 space-y-1">
        {segments.map((seg, i) => (
          <li key={seg.id} className="flex items-center gap-2 text-[12px]">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: CHART_TOKENS[i % CHART_TOKENS.length] }}
            />
            <span className="truncate font-mono">{seg.label}</span>
            <span className="ml-auto shrink-0 tabular-nums">{seg.amount}</span>
            <span className="w-8 shrink-0 text-right text-muted-foreground tabular-nums">
              {seg.pct}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
