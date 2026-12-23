"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface BackProps {
  href: string;
  /** aria-label for the icon button (defaults to "Back"). */
  label?: string;
}

export interface CompactPageHeaderProps {
  /** Back-to-parent action rendered as a leading icon button. */
  back?: BackProps;
  /** Primary identifier for the page (the page's "what is this"). */
  title: React.ReactNode;
  /** Secondary at-a-glance facts shown to the right of the title,
   *  separated by vertical pipes. Each entry is one cell. */
  meta?: React.ReactNode[];
  /** Right-aligned action slot (buttons, dropdowns, status pills). */
  trailing?: React.ReactNode;
  /** When true, sticks to the top of the nearest scrollable ancestor
   *  with a solid backdrop so scrolled content doesn't bleed through.
   *  The scroll container must allow children to be sticky (default
   *  flex / block parents are fine). */
  sticky?: boolean;
  className?: string;
}

/** Single-row, low-chrome page header. Designed for detail pages where
 *  vertical real estate is precious and you want the at-a-glance facts
 *  (status, timestamp, id) inline with the title rather than stacked
 *  beneath a giant h1.
 *
 *  Pair with `PageHeader` for list pages that want the traditional
 *  larger heading + description layout. */
export function CompactPageHeader({
  back,
  title,
  meta = [],
  trailing,
  sticky = false,
  className,
}: CompactPageHeaderProps) {
  return (
    <header
      className={cn(
        "flex h-8 items-center gap-2 text-sm",
        // Sticky pins to the top of the nearest scroll container and
        // gives itself a solid backdrop so scrolled content does not
        // bleed through. `-mx-6` extends the background out to cover
        // the parent's horizontal `px-6` gutters; we do NOT extend
        // vertically, so the caller is expected to keep the parent's
        // top padding small (or zero) when using `sticky`.
        sticky &&
          "sticky top-0 z-10 -mx-6 border-b bg-background/95 px-6 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80",
        className,
      )}
    >
      {back ? (
        <Button
          variant="ghost"
          size="icon"
          asChild
          className="size-7 shrink-0"
          aria-label={back.label ?? "Back"}
        >
          <Link href={back.href}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
      ) : null}
      <h1 className="shrink-0 truncate font-semibold">{title}</h1>
      {meta.length > 0 ? (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {meta.map((item, i) => (
            // Meta entries are positional and stable per render; the
            // caller's own React element keys (when present) take effect
            // inside the entry. The fragment key is just for ordering.
            // biome-ignore lint/suspicious/noArrayIndexKey: positional cells
            <Fragment key={i}>
              <Sep />
              {item}
            </Fragment>
          ))}
        </div>
      ) : null}
      {trailing ? (
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {trailing}
        </div>
      ) : null}
    </header>
  );
}

function Sep() {
  return (
    <span className="text-muted-foreground/40" aria-hidden>
      |
    </span>
  );
}
