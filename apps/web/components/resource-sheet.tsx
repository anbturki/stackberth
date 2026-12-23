"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const SIZE_CLASSES = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-xl",
  xl: "sm:max-w-3xl",
  "2xl": "sm:max-w-4xl",
} as const;

export type ResourceSheetSize = keyof typeof SIZE_CLASSES;

export interface ResourceSheetProps {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  /** When set, a sticky header is rendered with title + optional
   *  description. Omit if `children` already provides its own header
   *  (e.g. a form with internal layout). */
  title?: string;
  description?: string;
  /** Max width across responsive breakpoints. Defaults to "xl"
   *  (~max-w-3xl, fits the canonical create-form layout). */
  size?: ResourceSheetSize;
  side?: "right" | "left";
  children: React.ReactNode;
}

/**
 * Generic slide-out shell used across the dashboard for create/edit
 * flows. Provides:
 *
 * - Right-side slide animation (left optional)
 * - Sized width with responsive caps
 * - Optional sticky header
 * - Scrollable content area that children can fill via `min-h-full`
 *   + own their own sticky footers
 *
 * Children own internal layout (padding, scroll, footers). The Sheet
 * itself adds no horizontal padding.
 */
export function ResourceSheet({
  open,
  onOpenChange,
  title,
  description,
  size = "xl",
  side = "right",
  children,
}: ResourceSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        className={cn(
          "inset-y-4 flex h-auto w-full flex-col gap-0 rounded-lg border p-0 shadow-xl",
          side === "right" ? "right-4" : "left-4",
          SIZE_CLASSES[size],
        )}
      >
        {title ? (
          <SheetHeader className="shrink-0 gap-0.5 border-b px-5 py-3">
            <SheetTitle className="leading-tight">{title}</SheetTitle>
            {description ? (
              <SheetDescription className="leading-snug">
                {description}
              </SheetDescription>
            ) : null}
          </SheetHeader>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
