"use client";

import type { FieldError } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Hex pattern matches what <input type="color"> can produce / accept. Other
// CSS color forms (oklch/rgb/hsl/...) are valid via the text input but can't
// round-trip through the native picker - we fall back to a neutral swatch
// preview and seed the picker with #888888.
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function ColorField({
  id,
  label,
  description,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  description?: string;
  value: string | null | undefined;
  onChange: (next: string | null) => void;
  error?: FieldError;
}) {
  const raw = value ?? "";
  const pickerHex = HEX_RE.test(raw) ? raw : "#888888";
  const swatchColor = raw || "transparent";

  const set = (next: string) => {
    const trimmed = next.trim();
    onChange(trimmed === "" ? null : trimmed);
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[12.5px] font-medium">
        {label}
      </Label>
      <div className="flex items-stretch gap-2">
        <label
          htmlFor={`${id}-picker`}
          className="border-input bg-background relative inline-flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-md border shadow-sm transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1"
          title="Pick a color (hex only)"
        >
          <span
            className="absolute inset-0"
            style={{ backgroundColor: swatchColor }}
            aria-hidden
          />
          <input
            id={`${id}-picker`}
            type="color"
            value={pickerHex}
            onChange={(e) => set(e.target.value)}
            className="sr-only"
          />
        </label>
        <Input
          id={id}
          type="text"
          placeholder="#1abc9c or oklch(0.39 0.1 252.23)"
          value={raw}
          onChange={(e) => set(e.target.value)}
          className="font-mono text-[12.5px]"
          spellCheck={false}
          autoComplete="off"
        />
      </div>
      {description ? (
        <p className="text-muted-foreground text-[11px]">{description}</p>
      ) : null}
      {error ? (
        <p className="text-destructive text-[11.5px]">{error.message}</p>
      ) : null}
    </div>
  );
}
