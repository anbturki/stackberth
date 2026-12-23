import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="border-border flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed px-6 py-8 text-center">
      {Icon && (
        <div className="bg-muted text-muted-foreground flex h-9 w-9 items-center justify-center rounded-full">
          <Icon className="h-4 w-4" />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-[13px] font-medium">{title}</p>
        {description && (
          <p className="text-muted-foreground mx-auto max-w-md text-[12px] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
