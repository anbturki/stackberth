"use client";

import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const SCROLL_BUFFER = 4;

export interface TabStripItem {
  id: string;
  label: React.ReactNode;
  icon?: LucideIcon;
  /** When set, renders the tab as an `<a>` Link to this URL. Otherwise
   *  renders as a `<button>` that calls `onSelect`. */
  href?: string;
  /** Native title attribute / tooltip. */
  title?: string;
  disabled?: boolean;
}

export interface TabStripProps {
  /** Accessibility label for the surrounding `<nav>`. Required so the
   *  strip's purpose is clear to screen readers. */
  ariaLabel: string;
  items: TabStripItem[];
  /** Tab id currently rendered as active. `null` for "none active". */
  activeId: string | null;
  /** Called when a button-mode tab is clicked. Ignored for link-mode
   *  tabs (they navigate via href). */
  onSelect?: (id: string) => void;
  /** Slot rendered on the right edge of the strip (e.g. an action
   *  button or a "+ New agent" trigger). */
  trailing?: React.ReactNode;
  className?: string;
}

/** Horizontal strip of tabs with overflow scroll, arrow buttons that
 *  appear only when the strip overflows, and a trailing action slot.
 *
 *  Two render modes per item:
 *  - `href`: an anchor that navigates (AgentSwitcher pattern).
 *  - no `href`: a button that calls `onSelect(item.id)` (the
 *    state-based tab pattern used by CallDetail).
 *
 *  Visual: h-10 strip with a bottom border; active tab gets a 2px
 *  primary-color bottom-border overlap. Originally extracted from
 *  `features/agents/components/agent-switcher.tsx`.
 */
export function TabStrip({
  ariaLabel,
  items,
  activeId,
  onSelect,
  trailing,
  className,
}: TabStripProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > SCROLL_BUFFER);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - SCROLL_BUFFER);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => updateScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [updateScrollState]);

  // Re-evaluate edges when the items list changes (new items shift
  // scrollWidth).
  useEffect(() => {
    updateScrollState();
  }, [updateScrollState]);

  function scrollByPage(direction: -1 | 1) {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        "flex h-10 shrink-0 items-stretch justify-between gap-2 border-b",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-stretch gap-1">
        <ArrowButton
          direction="left"
          onClick={() => scrollByPage(-1)}
          hidden={!canScrollLeft}
        />

        <div
          ref={scrollRef}
          className="scrollbar-hide flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto"
        >
          {items.map((item) => (
            <TabStripTab
              key={item.id}
              item={item}
              active={item.id === activeId}
              onSelect={onSelect}
            />
          ))}
        </div>

        <ArrowButton
          direction="right"
          onClick={() => scrollByPage(1)}
          hidden={!canScrollRight}
        />
      </div>

      {trailing ? (
        <div className="flex shrink-0 items-center gap-1 pr-2">{trailing}</div>
      ) : null}
    </nav>
  );
}

interface TabStripTabProps {
  item: TabStripItem;
  active: boolean;
  onSelect?: (id: string) => void;
}

function TabStripTab({ item, active, onSelect }: TabStripTabProps) {
  const Icon = item.icon;
  const tabClass = cn(
    "group -mb-px flex shrink-0 items-center gap-2 border-b-2 border-transparent px-2 transition-colors",
    item.disabled && "cursor-not-allowed opacity-50",
    active ? "border-b-primary" : "hover:bg-muted/40",
  );
  const inner = (
    <>
      {Icon ? (
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-md",
            active
              ? "bg-primary/15 text-primary"
              : "bg-muted text-muted-foreground group-hover:text-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
      ) : null}
      <span
        className={cn(
          "block max-w-[160px] truncate text-sm",
          active
            ? "font-medium text-foreground"
            : "text-muted-foreground group-hover:text-foreground",
        )}
      >
        {item.label}
      </span>
    </>
  );

  if (item.href) {
    return (
      <Link href={item.href} title={item.title} className={tabClass}>
        {inner}
      </Link>
    );
  }
  return (
    <button
      type="button"
      title={item.title}
      disabled={item.disabled}
      onClick={() => onSelect?.(item.id)}
      className={tabClass}
      aria-current={active ? "page" : undefined}
    >
      {inner}
    </button>
  );
}

interface ArrowButtonProps {
  direction: "left" | "right";
  onClick: () => void;
  hidden: boolean;
}

function ArrowButton({ direction, onClick, hidden }: ArrowButtonProps) {
  const Icon = direction === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Scroll ${direction}`}
      aria-hidden={hidden}
      tabIndex={hidden ? -1 : 0}
      className={cn(
        "grid size-7 shrink-0 self-center place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground",
        hidden && "pointer-events-none opacity-0",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
