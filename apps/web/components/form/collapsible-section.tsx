"use client";

import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface CollapsibleSectionProps {
  label: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}

// Bordered, titled section that expands on click. Used for optional form
// blocks (env vars, advanced settings) the user opts into.
export function CollapsibleSection({
  label,
  defaultOpen = false,
  children,
  className,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn("rounded-md border", className)}
    >
      <CollapsibleTrigger className="hover:bg-accent/40 flex w-full items-center gap-2 rounded-t-md px-3 py-2.5 text-left text-[12px] font-semibold transition-colors">
        <ChevronRight
          className={cn("size-3.5 transition-transform", open && "rotate-90")}
        />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t px-3 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
