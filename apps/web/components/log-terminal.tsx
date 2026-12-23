"use client";

import { ArrowDownToLine, RotateCw } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const STICK_THRESHOLD_PX = 24;

export type LogTone = "err" | "warn" | "out";

const ERR_RE = /\b(error|err|fatal|panic|exception|fail(?:ed)?)\b/i;
const WARN_RE = /\bwarn(?:ing)?\b/i;

export function lineTone(line: string): LogTone {
  if (ERR_RE.test(line)) return "err";
  if (WARN_RE.test(line)) return "warn";
  return "out";
}

export interface LogRow {
  n: number;
  text: string;
  // Computed from text when omitted (callers that already filter by tone pass
  // it to avoid recomputing).
  tone?: LogTone;
}

interface Props {
  title: string;
  rows: LogRow[];
  status?: ReactNode;
  empty?: ReactNode;
  heightClassName?: string;
  // When the stream errors, callers pass onRetry to expose an inline retry
  // control in the chrome bar without hiding the output already received.
  onRetry?: () => void;
}

export function LogTerminal({
  title,
  rows,
  status,
  empty,
  heightClassName = "h-[420px]",
  onRetry,
}: Props) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [atTail, setAtTail] = useState(true);

  // Layout effect + rAF re-pin: catches lines that reflow after first paint
  // (wrapped long lines), which a plain post-paint scroll misses.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || !atTail || rows.length === 0) return;
    el.scrollTop = el.scrollHeight;
    const raf = requestAnimationFrame(() => {
      const cur = bodyRef.current;
      if (cur && atTail) cur.scrollTop = cur.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [atTail, rows.length]);

  return (
    <div className={cn("term relative", heightClassName)}>
      <div className="term-bar">
        <span className="term-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="mono ml-1">{title}</span>
        <span className="flex-1" />
        {status ? (
          <span className="inline-flex items-center gap-1.5">{status}</span>
        ) : null}
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="ml-2 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px]"
          >
            <RotateCw className="size-3" />
            Retry
          </button>
        ) : null}
      </div>
      <div
        ref={bodyRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtTail(
            el.scrollHeight - el.scrollTop - el.clientHeight <=
              STICK_THRESHOLD_PX,
          );
        }}
        className="term-body"
      >
        {rows.length === 0 ? (
          <span className="faint italic">{empty ?? "no log output"}</span>
        ) : (
          rows.map((r) => (
            <div className="logln" key={`${r.n}:${r.text.slice(0, 32)}`}>
              <span className="log-ts min-w-10 text-right">{r.n}</span>
              <span
                className={cn("log-msg", `log-${r.tone ?? lineTone(r.text)}`)}
              >
                {r.text || " "}
              </span>
            </div>
          ))
        )}
      </div>
      {!atTail && rows.length > 0 && (
        <button
          type="button"
          onClick={() => {
            const el = bodyRef.current;
            if (!el) return;
            el.scrollTop = el.scrollHeight;
            setAtTail(true);
          }}
          className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full border bg-[var(--surface-hover)] px-2.5 py-1 text-[10.5px]"
        >
          <ArrowDownToLine className="size-3" />
          Jump to live
        </button>
      )}
    </div>
  );
}
