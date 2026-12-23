import type { ReactNode } from "react";

// Label-over-value cell used on detail pages (cluster overview, admin
// cluster detail, etc.). Plain server-component; pass any ReactNode for
// the value.
export function DetailField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <span className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span>{children}</span>
    </div>
  );
}
