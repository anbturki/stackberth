"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface MultiSelectOption<TValue extends string> {
  value: TValue;
  /** Optional - falls back to `value` for display. */
  label?: string;
  /** Secondary line shown below the label inside the popover. */
  description?: string;
}

interface MultiSelectProps<TValue extends string> {
  options: ReadonlyArray<MultiSelectOption<TValue>>;
  selected: TValue[];
  onChange: (next: TValue[]) => void;
  placeholder?: string;
  /** Shown when N > 1 items are selected. Receives the count. */
  selectedSummary?: (count: number) => string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  className?: string;
  /** Monospace styling for the trigger label + option labels. Useful for
   *  event-name lists or other identifier-ish values. */
  monospace?: boolean;
}

/** Generic reusable multi-select dropdown. Trigger looks like a
 *  shadcn Select; popover body uses Command (cmdk) for search +
 *  checkable items. Width matches the parent (w-full) so it lines
 *  up with sibling Input / SelectTrigger w-full fields. */
export function MultiSelect<TValue extends string>({
  options,
  selected,
  onChange,
  placeholder = "Select...",
  selectedSummary = (count) => `${count} selected`,
  searchPlaceholder = "Search...",
  emptyMessage = "No matches.",
  className,
  monospace = false,
}: MultiSelectProps<TValue>) {
  const [open, setOpen] = useState(false);

  function toggle(value: TValue) {
    const next = selected.includes(value)
      ? selected.filter((v) => v !== value)
      : [...selected, value];
    onChange(next);
  }

  const triggerLabel =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : selectedSummary(selected.length);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between font-normal", className)}
        >
          <span
            className={cn(
              "truncate",
              selected.length === 0 && "text-muted-foreground",
              selected.length === 1 && monospace && "font-mono text-sm",
            )}
          >
            {triggerLabel}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const isSelected = selected.includes(option.value);
                const label = option.label ?? option.value;
                return (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    onSelect={() => toggle(option.value)}
                    className="flex items-start gap-2"
                  >
                    <Check
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        isSelected ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <div className="grid gap-0.5">
                      <span className={cn("text-sm", monospace && "font-mono")}>
                        {label}
                      </span>
                      {option.description ? (
                        <span className="text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      ) : null}
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
