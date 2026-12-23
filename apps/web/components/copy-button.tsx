"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CopyButtonProps {
  /** Text written to the clipboard on click. */
  text: string;
  /** Button label shown next to the icon. Default ``"Copy"``. */
  label?: string;
  /** Label shown briefly after a successful copy. Default ``"Copied"``. */
  copiedLabel?: string;
  /** Visual variant; matches shadcn ``<Button>``. */
  variant?: React.ComponentProps<typeof Button>["variant"];
  /** Render as a compact square icon button (no label). */
  iconOnly?: boolean;
  className?: string;
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied",
  variant,
  iconOnly,
  className,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function onClick() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable - intentional silent failure.
    }
  }

  const Icon = copied ? Check : Copy;
  const ariaLabel = copied ? copiedLabel : label;

  if (iconOnly) {
    return (
      <Button
        type="button"
        variant={variant ?? "ghost"}
        size="icon-xs"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn("text-muted-foreground", className)}
      >
        <Icon />
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={variant ?? "outline"}
      size="sm"
      onClick={onClick}
      className={cn("h-8 gap-1.5 text-xs", className)}
    >
      <Icon className="size-3.5" />
      {copied ? copiedLabel : label}
    </Button>
  );
}
