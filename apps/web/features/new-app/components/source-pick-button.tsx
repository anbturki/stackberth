"use client";

import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function SourcePickButton({
  icon: Icon,
  title,
  subtitle,
  active,
  disabled,
  onClick,
}: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-active={active ? "1" : undefined}
      className={cn(
        "group flex w-full items-center gap-3 rounded-md border px-3 py-3 text-left transition-colors",
        "hover:border-primary/40 hover:bg-accent",
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:border-border",
        active ? "border-primary/50 bg-primary/5" : "border-border bg-card",
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border",
          active
            ? "border-primary/40 bg-primary/10 text-primary"
            : "border-border bg-secondary text-muted-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] font-semibold">{title}</span>
        <span className="text-muted-foreground text-[11.5px] leading-snug">
          {subtitle}
        </span>
      </span>
      <ChevronRight className="text-muted-foreground size-3.5 shrink-0" />
    </button>
  );
}
