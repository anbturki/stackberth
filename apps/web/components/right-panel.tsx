"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsNarrow } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

interface RightPanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  /** Inline panel width when docked. Defaults to 380px. */
  width?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Reusable right-side detail panel. Responsive:
 *
 * - Wide screens (>= 1024px): docks inline as an `<aside>`. The main
 *   column reflows next to it. Behaves like a sidebar.
 * - Narrow screens (< 1024px): falls back to a Sheet overlay so the main
 *   column doesn't get squeezed.
 *
 * Use for: provider config editors, real-time talk transcript / VAD
 * streams, contextual help, etc. Not for transient modals (use `Sheet`
 * directly).
 */
export function RightPanel({
  open,
  onClose,
  title,
  description,
  width = 380,
  className,
  children,
}: RightPanelProps) {
  const isNarrow = useIsNarrow();

  if (isNarrow) {
    return (
      <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            {description ? (
              <SheetDescription>{description}</SheetDescription>
            ) : null}
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 pb-6">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  if (!open) return null;

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-l bg-background",
        className,
      )}
      style={{ width }}
    >
      <PanelHeader title={title} description={description} onClose={onClose} />
      <div className="flex-1 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}

function PanelHeader({
  title,
  description,
  onClose,
}: {
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <header className="flex items-start justify-between gap-2 border-b px-4 py-3">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold">{title}</h2>
        {description ? (
          <p className="truncate text-xs text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0"
        onClick={onClose}
        aria-label="Close panel"
      >
        <X className="h-4 w-4" />
      </Button>
    </header>
  );
}
