import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// `avatar` (when provided) overrides the icon slot - resource pages use it
// to render a logo/thumbnail instead of a generic lucide icon.
export function PageHeader({
  icon: Icon,
  avatar,
  title,
  description,
  actions,
}: {
  icon?: LucideIcon;
  avatar?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4 pb-5">
      <div className="flex items-start gap-3">
        {avatar ??
          (Icon && (
            <div className="bg-secondary border-border text-muted-foreground flex h-9 w-9 items-center justify-center rounded-md border">
              <Icon className="h-4 w-4" />
            </div>
          ))}
        <div className="flex flex-col gap-0.5">
          <h1 className="text-[20px] font-[640] tracking-tight leading-tight">
            {title}
          </h1>
          {description && (
            <p className="text-muted-foreground text-[12px]">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}
