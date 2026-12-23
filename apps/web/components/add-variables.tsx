"use client";

import { Check, FileText, Lock, Plus, Unlock, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface EnvVarEntry {
  key: string;
  value: string;
  secret: boolean;
}

// Keys whose name hints at a credential get the secret toggle pre-set on paste.
const SECRETISH = /secret|key|token|password|dsn/i;

type DraftRow = EnvVarEntry & { id: string };

interface AddVariablesProps {
  // Already-committed keys, UPPERCASED, so the draft can flag collisions.
  existingKeys?: Set<string>;
  onAdd: (rows: EnvVarEntry[]) => void;
  onCancel: () => void;
  onToast?: (message: string) => void;
}

// Reusable draft card: manual KEY/value rows (each with a secret toggle) or a
// pasted .env blob. Manages its own draft + validation; returns clean rows via
// onAdd. The caller owns the committed list and the collision-key set.
export function AddVariables({
  existingKeys,
  onAdd,
  onCancel,
  onToast,
}: AddVariablesProps) {
  const idPrefix = useId();
  const counter = useRef(0);
  const makeRow = (key = "", value = "", secret = false): DraftRow => ({
    id: `${idPrefix}-${counter.current++}`,
    key,
    value,
    secret,
  });

  const [draft, setDraft] = useState<DraftRow[]>(() => [makeRow()]);
  const [paste, setPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const keys = existingKeys ?? new Set<string>();

  const setRow = (i: number, patch: Partial<EnvVarEntry>) =>
    setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => setDraft((d) => [...d, makeRow()]);
  const removeRow = (i: number) =>
    setDraft((d) => (d.length > 1 ? d.filter((_, j) => j !== i) : [makeRow()]));

  const applyPaste = () => {
    const rows = pasteText
      .split("\n")
      .map((ln) => ln.trim())
      .filter((ln) => ln && !ln.startsWith("#") && ln.includes("="))
      .map((ln) => {
        const eq = ln.indexOf("=");
        const key = ln
          .slice(0, eq)
          .trim()
          .replace(/^export\s+/, "");
        const value = ln
          .slice(eq + 1)
          .trim()
          .replace(/^["']|["']$/g, "");
        return makeRow(key, value, SECRETISH.test(key));
      })
      .filter((r) => r.key);
    if (!rows.length) {
      onToast?.("No KEY=VALUE lines found");
      return;
    }
    setDraft(rows);
    setPaste(false);
    setPasteText("");
  };

  const validRows = draft.filter((r) => r.key.trim());
  const upperKeys = validRows.map((r) => r.key.trim().toUpperCase());
  const dupInDraft = new Set(upperKeys).size !== upperKeys.length;
  const collides = upperKeys.some((k) => keys.has(k));
  const canSave = validRows.length > 0 && !dupInDraft && !collides;

  const save = () => {
    if (!canSave) return;
    onAdd(
      validRows.map((r) => ({
        key: r.key.trim(),
        value: r.value,
        secret: r.secret,
      })),
    );
  };

  return (
    <div className="border-primary/30 bg-card flex flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold">Add variables</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setPaste((p) => !p)}
        >
          <FileText className="size-3.5" />
          {paste ? "Enter manually" : "Paste .env"}
        </Button>
      </div>

      {paste ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={"KEY=value\nAPI_TOKEN=sk_live_...\n# comments ignored"}
            className="min-h-28 font-mono text-[12px]"
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPaste(false);
                setPasteText("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!pasteText.trim()}
              onClick={applyPaste}
            >
              <Check className="size-3.5" />
              Parse lines
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {draft.map((r, i) => (
              <div key={r.id} className="flex items-center gap-2">
                <Input
                  className="h-8 flex-1 font-mono text-[12px]"
                  value={r.key}
                  placeholder="KEY"
                  onChange={(e) =>
                    setRow(i, {
                      key: e.target.value.replace(/\s+/g, "_").toUpperCase(),
                    })
                  }
                />
                <Input
                  className="h-8 flex-1 font-mono text-[12px]"
                  type={r.secret ? "password" : "text"}
                  value={r.value}
                  placeholder="value"
                  onChange={(e) => setRow(i, { value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && i === draft.length - 1) addRow();
                  }}
                />
                <button
                  type="button"
                  onClick={() => setRow(i, { secret: !r.secret })}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium",
                    r.secret
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  {r.secret ? (
                    <Lock className="size-3" />
                  ) : (
                    <Unlock className="size-3" />
                  )}
                  {r.secret ? "secret" : "plain"}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive size-8 shrink-0"
                  onClick={() => removeRow(i)}
                  aria-label="Remove row"
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addRow}
            className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-[12px]"
          >
            <Plus className="size-3" />
            Add another
          </button>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                "flex-1 text-[11px]",
                collides || dupInDraft
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {collides
                ? "A variable with that name already exists."
                : dupInDraft
                  ? "Duplicate keys in the list."
                  : null}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={!canSave} onClick={save}>
              <Check className="size-3.5" />
              {validRows.length > 1
                ? `Add ${validRows.length} variables`
                : "Add variable"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
