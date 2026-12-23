"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface KeyValueEntry {
  key: string;
  value: string;
}

interface KeyValueEditorProps {
  entries: KeyValueEntry[];
  onChange: (next: KeyValueEntry[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  maxEntries?: number;
}

/** Inline key/value list editor used for metadata, HTTP headers,
 *  SIP headers, etc. UI-only; persists nothing. Caller owns the list.
 *  Stable row keys come from a ref-backed counter (entry shape has no
 *  id field, and empty keys make index-as-key unsafe across removals). */
export function KeyValueEditor({
  entries: entriesProp,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addLabel = "Add entry",
  maxEntries = 40,
}: KeyValueEditorProps) {
  // Callers sometimes pass undefined when the form field hasn't been
  // initialized (e.g. an optional schema field). Treat that as empty
  // so the rest of the component doesn't have to nil-check.
  const entries: KeyValueEntry[] = entriesProp ?? [];
  const idPrefix = useId();
  const counter = useRef(0);
  const idsRef = useRef<string[]>([]);
  // Top up the id list to match entries.length without re-keying existing rows.
  while (idsRef.current.length < entries.length) {
    idsRef.current.push(`${idPrefix}-${counter.current++}`);
  }
  if (idsRef.current.length > entries.length) {
    idsRef.current = idsRef.current.slice(0, entries.length);
  }

  const update = (index: number, patch: Partial<KeyValueEntry>) => {
    const next = entries.map((entry, i) =>
      i === index ? { ...entry, ...patch } : entry,
    );
    onChange(next);
  };

  const remove = (index: number) => {
    idsRef.current = idsRef.current.filter((_, i) => i !== index);
    onChange(entries.filter((_, i) => i !== index));
  };

  const add = () => {
    if (entries.length >= maxEntries) return;
    onChange([...entries, { key: "", value: "" }]);
  };

  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">No entries yet.</p>
      ) : null}
      {entries.map((entry, index) => (
        <div key={idsRef.current[index]} className="flex items-center gap-2">
          <Input
            className="h-8 flex-1 text-xs"
            placeholder={keyPlaceholder}
            value={entry.key}
            onChange={(e) => update(index, { key: e.target.value })}
          />
          <Input
            className="h-8 flex-1 text-xs"
            placeholder={valuePlaceholder}
            value={entry.value}
            onChange={(e) => update(index, { value: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => remove(index)}
            aria-label="Remove entry"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 w-fit gap-1 px-2 text-xs"
        onClick={add}
        disabled={entries.length >= maxEntries}
      >
        <Plus className="size-3" />
        {addLabel}
      </Button>
    </div>
  );
}
