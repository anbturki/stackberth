"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

export function CollapsibleSection({
  title,
  defaultOpen,
  flat,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  flat?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  if (flat) {
    return (
      <section className="space-y-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="hover:text-foreground text-muted-foreground inline-flex items-center gap-1.5 text-[14px] font-semibold"
        >
          {open ? (
            <ChevronDown className="size-4" />
          ) : (
            <ChevronRight className="size-4" />
          )}
          <span className="text-foreground">{title}</span>
        </button>
        {open ? children : null}
      </section>
    );
  }
  return (
    <section className="bg-card rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="hover:bg-secondary/40 flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left"
      >
        <span className="text-[14px] font-semibold">{title}</span>
        {open ? (
          <ChevronDown className="text-muted-foreground size-4" />
        ) : (
          <ChevronRight className="text-muted-foreground size-4" />
        )}
      </button>
      {open && (
        <div className="border-border/60 space-y-3 border-t px-4 py-3">
          {children}
        </div>
      )}
    </section>
  );
}
