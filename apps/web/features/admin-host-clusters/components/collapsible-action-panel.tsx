"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";

export function CollapsibleActionPanel({
  title,
  icon: Icon,
  description,
  command,
  defaultOpen,
  flat,
}: {
  title: string;
  icon: ComponentType<{ className?: string }>;
  description: ReactNode;
  command: string | null;
  defaultOpen?: boolean;
  flat?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  if (flat) {
    return <CommandBlock command={command} />;
  }
  return (
    <section className="bg-card rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="hover:bg-secondary/40 flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2.5">
          <Icon className="text-muted-foreground size-4" />
          <span className="text-[13.5px] font-medium">{title}</span>
        </div>
        {open ? (
          <ChevronDown className="text-muted-foreground size-4" />
        ) : (
          <ChevronRight className="text-muted-foreground size-4" />
        )}
      </button>
      {open && (
        <div className="border-border/60 space-y-2 border-t px-4 py-3">
          <p className="text-muted-foreground text-[11.5px]">{description}</p>
          <CommandBlock command={command} />
        </div>
      )}
    </section>
  );
}

function CommandBlock({ command }: { command: string | null }) {
  if (command === null) {
    return <div className="bg-secondary h-9 animate-pulse rounded-md border" />;
  }
  return (
    <div className="flex items-stretch gap-2">
      <pre className="bg-secondary flex-1 overflow-x-auto rounded-md border px-3 py-2 font-mono text-[11px] leading-relaxed">
        {command}
      </pre>
      <CopyButton text={command} />
    </div>
  );
}
