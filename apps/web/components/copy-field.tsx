"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function CopyField({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard may be unavailable - intentional silent failure.
    }
  }

  return (
    <button type="button" className={cn("copyfield", className)} onClick={copy}>
      <span className="mono min-w-0 flex-1 truncate text-left">{value}</span>
      {copied ? (
        <Check className="text-ok size-3.5 shrink-0" />
      ) : (
        <Copy className="faint size-3.5 shrink-0" />
      )}
    </button>
  );
}
