"use client";

import {
  Copy,
  Download,
  Loader2,
  Pause,
  Play,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { type LogRow, LogTerminal, lineTone } from "@/components/log-terminal";
import { Seg } from "@/components/seg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LogStreamState } from "@/hooks/use-build-logs";

const MAX_LINES = 10_000;

function emptyMessage(state: LogStreamState, lineCount: number): string {
  if (state === "connecting") return "connecting...";
  if (state === "closed") return "stream closed";
  if (lineCount > 0) return "no lines match the filter";
  return "no log output";
}

const LOG_LEVELS = ["all", "err"] as const;
type LogLevel = (typeof LOG_LEVELS)[number];

export function LiveLog({
  serviceId,
  instanceKey,
  title,
}: {
  serviceId: string;
  instanceKey: string;
  title: string;
}) {
  const [lines, setLines] = useState<string[]>([]);
  const [state, setState] = useState<LogStreamState>("connecting");
  const [paused, setPaused] = useState(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LogLevel>("all");
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    setLines([]);
    setState("connecting");
    if (instanceKey === "no-instance") {
      setState("closed");
      return;
    }
    const url = `/api/services/${serviceId}/log-stream`;
    const es = new EventSource(url, { withCredentials: true });
    const onLog = (e: MessageEvent) => {
      if (pausedRef.current) return;
      try {
        const { line } = JSON.parse(e.data) as { line: string };
        setLines((prev) => {
          const next = [...prev, line];
          if (next.length > MAX_LINES) next.splice(0, next.length - MAX_LINES);
          return next;
        });
      } catch {
        // malformed payload from SSE; skip
      }
    };
    const onDone = () => setState("closed");
    const onOpen = () => setState("open");
    const onError = () => setState("connecting");
    es.addEventListener("log", onLog);
    es.addEventListener("done", onDone);
    es.addEventListener("open", onOpen);
    es.addEventListener("error", onError);
    return () => {
      es.removeEventListener("log", onLog);
      es.removeEventListener("done", onDone);
      es.removeEventListener("open", onOpen);
      es.removeEventListener("error", onError);
      es.close();
    };
  }, [serviceId, instanceKey]);

  const visible = useMemo<LogRow[]>(() => {
    const q = query.trim().toLowerCase();
    const rows: LogRow[] = [];
    lines.forEach((line, i) => {
      const tone = lineTone(line);
      if (level === "err" && tone !== "err") return;
      if (q && !line.toLowerCase().includes(q)) return;
      rows.push({ n: i + 1, text: line, tone });
    });
    return rows;
  }, [lines, query, level]);

  const onCopy = useCallback(async () => {
    if (lines.length === 0) return;
    await navigator.clipboard.writeText(lines.join("\n"));
    toast.success(`Copied ${lines.length.toLocaleString()} lines`);
  }, [lines]);

  const onDownload = useCallback(() => {
    if (lines.length === 0) return;
    const blob = new Blob([`${lines.join("\n")}\n`], { type: "text/plain" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `${serviceId}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(href);
  }, [lines, serviceId]);

  const live = state === "open" && !paused;

  const STATE_LABELS: Record<LogStreamState, string> = {
    open: paused ? "paused" : "live",
    connecting: "connecting",
    closed: "closed",
  };
  const stateLabel = STATE_LABELS[state];

  return (
    <div>
      <div className="mb-2.5 flex items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="faint pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs..."
            className="h-7 pl-8 text-[12px]"
          />
        </div>
        <Seg
          value={level}
          onChange={setLevel}
          options={[
            { value: "all", label: "All" },
            { value: "err", label: "Errors" },
          ]}
        />
        <span className="flex-1" />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setPaused((p) => !p)}
          disabled={state === "closed"}
        >
          {paused ? <Play /> : <Pause />}
          {paused ? "Resume" : "Pause tail"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={() => setLines([])}
          disabled={lines.length === 0}
          aria-label="Clear"
        >
          <Trash2 />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={onCopy}
          disabled={lines.length === 0}
          aria-label="Copy all lines"
        >
          <Copy />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={onDownload}
          disabled={lines.length === 0}
          aria-label="Download as .log"
        >
          <Download />
        </Button>
      </div>

      <LogTerminal
        title={title}
        rows={visible}
        status={
          <>
            {state === "connecting" && (
              <Loader2 className="size-3 animate-spin" />
            )}
            {live && <span className="size-1.5 rounded-full bg-[var(--ok)]" />}
            {stateLabel}
            {lines.length > 0 && ` · ${lines.length.toLocaleString()} lines`}
          </>
        }
        empty={emptyMessage(state, lines.length)}
      />
    </div>
  );
}
