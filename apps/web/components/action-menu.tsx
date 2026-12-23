"use client";

import type { LucideIcon } from "lucide-react";
import { MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export const ACTION_MENU_ENTRY = {
  ACTION: "action",
  SEPARATOR: "separator",
  LABEL: "label",
} as const;
export type ActionMenuEntryKind =
  (typeof ACTION_MENU_ENTRY)[keyof typeof ACTION_MENU_ENTRY];

type ActionEntry = {
  kind?: typeof ACTION_MENU_ENTRY.ACTION;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
};
type SeparatorEntry = { kind: typeof ACTION_MENU_ENTRY.SEPARATOR };
type LabelEntry = { kind: typeof ACTION_MENU_ENTRY.LABEL; label: string };

export type ActionMenuItem = ActionEntry | SeparatorEntry | LabelEntry;

// Stable, index-free keys: separators get a running ordinal, every other
// entry keys off its (unique-per-menu) label.
function keyedItems(
  items: ActionMenuItem[],
): { key: string; item: ActionMenuItem }[] {
  let separators = 0;
  return items.map((item) => {
    if (item.kind === ACTION_MENU_ENTRY.SEPARATOR) {
      separators += 1;
      return { key: `separator-${separators}`, item };
    }
    return {
      key: `${item.kind ?? ACTION_MENU_ENTRY.ACTION}-${item.label}`,
      item,
    };
  });
}

export function ActionMenu({
  items,
  trigger,
  align = "end",
  triggerLabel = "Actions",
  contentClassName,
}: {
  items: ActionMenuItem[];
  // Custom trigger element (rendered via asChild). Defaults to a kebab button.
  trigger?: ReactNode;
  align?: "start" | "center" | "end";
  triggerLabel?: string;
  contentClassName?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={triggerLabel}
          >
            <MoreHorizontal />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className={cn("w-auto min-w-44", contentClassName)}
      >
        {keyedItems(items).map(({ key, item }) => {
          if (item.kind === ACTION_MENU_ENTRY.SEPARATOR) {
            return <DropdownMenuSeparator key={key} />;
          }
          if (item.kind === ACTION_MENU_ENTRY.LABEL) {
            return (
              <DropdownMenuLabel key={key}>{item.label}</DropdownMenuLabel>
            );
          }
          const Icon = item.icon;
          return (
            <DropdownMenuItem
              key={key}
              variant={item.danger ? "destructive" : "default"}
              disabled={item.disabled}
              onSelect={item.onSelect}
            >
              {Icon && <Icon />}
              {item.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
