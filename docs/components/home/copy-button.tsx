"use client";
import { type CopyState, useCopy } from "./use-copy";

const LABEL: Record<CopyState, string> = {
  idle: "Copy",
  copied: "Copied",
  failed: "Not copied",
};

type CopyButtonProps = { text: string; className: string };

export function CopyButton({ text, className }: CopyButtonProps) {
  const { state, copy } = useCopy(text);
  return (
    <button type="button" className={className} onClick={copy}>
      <span aria-live="polite">{LABEL[state]}</span>
      <span className="sr-only"> {text}</span>
    </button>
  );
}
