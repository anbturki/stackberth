"use client";

import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export function KvField({
  label,
  value,
  mono = true,
  onCopy,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy: () => void;
}) {
  return (
    <Row label={label}>
      <span
        className={`flex-1 break-all text-[12px] ${mono ? "font-mono" : ""}`}
      >
        {value}
      </span>
      <CopyButton label={label} onCopy={onCopy} />
    </Row>
  );
}

export function KvSecretField({
  label,
  value,
  revealed,
  loading,
  onToggle,
  onCopy,
}: {
  label: string;
  value: string;
  revealed: boolean;
  loading: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  const display = revealed && value ? value : "•".repeat(24);
  return (
    <Row label={label}>
      <span className="flex-1 break-all font-mono text-[12px]">{display}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        onClick={onToggle}
        disabled={loading}
        aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`}
      >
        {revealed ? (
          <EyeOff className="h-3.5 w-3.5" />
        ) : (
          <Eye className="h-3.5 w-3.5" />
        )}
      </Button>
      <CopyButton label={label} onCopy={onCopy} loading={loading} />
    </Row>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border/60 grid grid-cols-[140px_1fr] items-center gap-3 border-b py-2 last:border-b-0">
      <span className="text-muted-foreground text-[10px] uppercase tracking-wider">
        {label}
      </span>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}

function CopyButton({
  label,
  onCopy,
  loading,
}: {
  label: string;
  onCopy: () => void;
  loading?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-7 w-7"
      onClick={onCopy}
      disabled={loading}
      aria-label={`Copy ${label}`}
    >
      {loading ? (
        <Check className="h-3.5 w-3.5 animate-pulse" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </Button>
  );
}
