import type { ReactNode } from "react";

export function SectionHeader({
  title,
  count,
  actions,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      <h2 className="text-muted-foreground text-[12px] font-semibold uppercase tracking-wider">
        {title}
      </h2>
      {count !== undefined && (
        <span className="bg-secondary border-border text-muted-foreground inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border px-1.5 text-[10px] font-medium tabular-nums">
          {count}
        </span>
      )}
      <div className="flex-1" />
      {actions}
    </div>
  );
}
