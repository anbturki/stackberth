"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type SegOption<T extends string> = {
  value: T;
  label: string;
  icon?: LucideIcon;
};

export function Seg<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
}: {
  options: ReadonlyArray<SegOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div className={cn("seg", className)} data-size={size} role="tablist">
      {options.map((o) => {
        const Icon = o.icon;
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            data-on={on ? "1" : "0"}
            onClick={() => onChange(o.value)}
          >
            {Icon && <Icon className="size-3.5" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
