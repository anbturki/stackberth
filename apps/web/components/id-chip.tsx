"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";

interface IdChipProps {
  label: string;
  value: string;
}

export function IdChip({ label, value }: IdChipProps) {
  async function copy() {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="group inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
    >
      <span>{label}:</span>
      <span className="font-mono">{truncateMiddle(value)}</span>
      <Copy className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
    </button>
  );
}

function truncateMiddle(s: string, head = 2, tail = 3): string {
  if (s.length <= head + tail + 3) return s;
  return `${s.slice(0, head)}...${s.slice(-tail)}`;
}
