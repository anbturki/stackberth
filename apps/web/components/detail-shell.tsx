"use client";

import { PanelRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

const DEFAULT_SIDEBAR_MIN_WIDTH = 280;
const DEFAULT_SIDEBAR_MAX_WIDTH = 360;
const INLINE_BREAKPOINT = "(min-width: 1024px)";

export interface DetailShellProps {
  /** Sticky bar above the main column (title, breadcrumbs, actions). */
  topBar: React.ReactNode;
  /** Primary scrollable content. */
  main: React.ReactNode;
  /** Optional collapsible right-side panel. When omitted, only top
   *  bar + main are rendered (single-column shell). */
  sidebar?: React.ReactNode;
  /** Optional full-width strip above the body row (e.g. tabs). */
  topStrip?: React.ReactNode;
  /** Title shown in the Sheet header when the sidebar collapses on
   *  narrow viewports. */
  sidebarTitle?: string;
  /** Label on the "open sidebar" button when the sidebar collapses. */
  sidebarToggleLabel?: string;
  /** localStorage key used to persist the sidebar width. Pass a
   *  feature-unique key so different consumers keep independent
   *  widths. */
  widthStorageKey?: string;
  /** Sidebar resize bounds (pixels). */
  sidebarMinWidth?: number;
  sidebarMaxWidth?: number;
  /** When true, the inline sidebar is hidden on wide viewports
   *  (canvas takes full width). The narrow-viewport Sheet is
   *  unaffected and still reachable via the collapsed-toggle button. */
  sidebarHidden?: boolean;
}

/**
 * Generic two-column shell: sticky top bar over a primary column +
 * optional resizable right sidebar. The sidebar collapses into a
 * Sheet below 1024px. Width is persisted per `widthStorageKey`.
 *
 * Used by feature-specific detail pages and creation flows that share
 * the same layout (agent editor, SIP trunk detail, SIP trunk create).
 */
export function DetailShell({
  topBar,
  main,
  sidebar,
  topStrip,
  sidebarTitle = "Details",
  sidebarToggleLabel = "Details",
  widthStorageKey,
  sidebarMinWidth = DEFAULT_SIDEBAR_MIN_WIDTH,
  sidebarMaxWidth = DEFAULT_SIDEBAR_MAX_WIDTH,
  sidebarHidden = false,
}: DetailShellProps) {
  const hasSidebar = sidebar !== undefined;
  const sidebarInline = useMediaQuery(INLINE_BREAKPOINT);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(sidebarMaxWidth);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (!widthStorageKey) return;
    const stored = window.localStorage.getItem(widthStorageKey);
    if (!stored) return;
    const parsed = Number(stored);
    if (Number.isFinite(parsed)) {
      setSidebarWidth(
        Math.min(sidebarMaxWidth, Math.max(sidebarMinWidth, parsed)),
      );
    }
  }, [widthStorageKey, sidebarMinWidth, sidebarMaxWidth]);

  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const delta = start.x - event.clientX;
      const next = Math.min(
        sidebarMaxWidth,
        Math.max(sidebarMinWidth, start.width + delta),
      );
      setSidebarWidth(next);
    },
    [sidebarMinWidth, sidebarMaxWidth],
  );

  const handlePointerUp = useCallback(() => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerup", handlePointerUp);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    setSidebarWidth((current) => {
      if (widthStorageKey) {
        window.localStorage.setItem(widthStorageKey, String(current));
      }
      return current;
    });
  }, [handlePointerMove, widthStorageKey]);

  function handleResizeStart(event: React.PointerEvent<HTMLElement>) {
    event.preventDefault();
    dragStartRef.current = { x: event.clientX, width: sidebarWidth };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  const collapsedSidebarButton =
    hasSidebar && !sidebarInline ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="absolute top-1.5 right-3 h-7 gap-1 px-2 text-xs"
        onClick={() => setSidebarOpen(true)}
      >
        <PanelRight className="h-3.5 w-3.5" />
        {sidebarToggleLabel}
      </Button>
    ) : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {topStrip}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative">
            {topBar}
            {collapsedSidebarButton}
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {main}
          </div>
        </section>

        {hasSidebar && sidebarInline && !sidebarHidden ? (
          <aside
            className="relative flex h-full shrink-0 flex-col overflow-y-auto border-l"
            style={{ width: sidebarWidth }}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: column-resize handle is a separator role; <button> keeps it focusable + clickable. */}
            <button
              type="button"
              role="separator"
              aria-label="Resize details panel"
              aria-orientation="vertical"
              aria-valuemin={sidebarMinWidth}
              aria-valuemax={sidebarMaxWidth}
              aria-valuenow={sidebarWidth}
              onPointerDown={handleResizeStart}
              className={cn(
                "group absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize border-0 bg-transparent p-0",
                "before:absolute before:inset-y-0 before:left-1 before:w-px before:bg-transparent",
                "hover:before:bg-primary/40",
              )}
            />
            {sidebar}
          </aside>
        ) : null}
      </div>

      {hasSidebar ? (
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="right" className="w-full p-0 sm:max-w-md">
            <SheetHeader className="border-b px-4 py-3">
              <SheetTitle className="text-sm">{sidebarTitle}</SheetTitle>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto">{sidebar}</div>
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}
