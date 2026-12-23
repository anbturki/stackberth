"use client";

import type {
  ServiceEnvVarScope,
  ServiceEnvVarSource,
} from "@aliturki/stackberth-common/schemas";
import { Eye, Plus } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { SectionHeader } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import {
  type Draft,
  EnvRow,
} from "@/features/services/components/env-vars-row";
import { EnvVarsTableSkeleton } from "./env-vars-table-skeleton";

export type EnvVarRow = {
  id: string;
  key: string;
  value: string | null;
  isSecret: boolean;
  scope: ServiceEnvVarScope;
  source: ServiceEnvVarSource;
};

export type PutBody = {
  upserts: Array<{
    key: string;
    value: string;
    isSecret: boolean;
    scope: ServiceEnvVarScope;
  }>;
  deletes: string[];
};

export type BulkPasteBody = {
  text: string;
  isSecret: boolean;
};

export type BulkPasteResult = {
  added: string[];
  updated: string[];
  unchanged: string[];
};

function rowsToDrafts(rows: EnvVarRow[]): Draft[] {
  return rows.map((r) => ({
    rowId: r.id,
    persistedId: r.id,
    key: r.key,
    value: r.value ?? "",
    isSecret: r.isSecret,
    scope: r.scope,
    valueDirty: false,
    revealed: !r.isSecret || r.value !== null,
    source: r.source,
  }));
}

export function EnvVarsEditor({
  title,
  rows,
  isPending,
  isSaving,
  reveal,
  onReveal,
  onPut,
  onBulkPaste,
  renderBulkPaste,
  emptyMessage = "No variables set.",
}: {
  title: string;
  rows: EnvVarRow[] | undefined;
  isPending: boolean;
  isSaving: boolean;
  reveal: boolean;
  onReveal: () => void;
  onPut: (body: PutBody) => Promise<void>;
  // Either supply a simple onBulkPaste (uses internal BulkPasteBox), or a
  // custom render-prop for richer per-scope UI (e.g. service scope adds a
  // scope picker). Both can't be set.
  onBulkPaste?: (body: BulkPasteBody) => Promise<BulkPasteResult>;
  renderBulkPaste?: (close: () => void) => ReactNode;
  emptyMessage?: string;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [deletedKeys, setDeletedKeys] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => {
    if (!rows) return;
    setDrafts(rowsToDrafts(rows));
    setDeletedKeys([]);
  }, [rows]);

  const dirty = useMemo(
    () =>
      deletedKeys.length > 0 ||
      drafts.some((d) => d.persistedId === null || d.valueDirty),
    [drafts, deletedKeys],
  );

  function addRow() {
    setDrafts((prev) => [
      ...prev,
      {
        rowId: crypto.randomUUID(),
        persistedId: null,
        key: "",
        value: "",
        isSecret: true,
        scope: "runtime",
        valueDirty: true,
        revealed: true,
        source: "user",
      },
    ]);
  }

  function removeRow(rowId: string) {
    setDrafts((prev) => {
      const next = prev.filter((d) => d.rowId !== rowId);
      const removed = prev.find((d) => d.rowId === rowId);
      if (removed?.persistedId && removed.key) {
        setDeletedKeys((d) => [...d, removed.key]);
      }
      return next;
    });
  }

  function patch(rowId: string, changes: Partial<Draft>) {
    setDrafts((prev) =>
      prev.map((d) => (d.rowId === rowId ? { ...d, ...changes } : d)),
    );
  }

  async function save() {
    const upserts: PutBody["upserts"] = [];
    for (const d of drafts) {
      if (d.source !== "user") continue;
      if (d.persistedId === null && !d.key.trim()) {
        toast.error("New rows need a key");
        return;
      }
      if (d.persistedId === null || d.valueDirty) {
        upserts.push({
          key: d.key.trim(),
          value: d.value,
          isSecret: d.isSecret,
          scope: d.scope,
        });
      }
    }
    if (upserts.length === 0 && deletedKeys.length === 0) {
      toast.info("Nothing to save");
      return;
    }
    try {
      await onPut({ upserts, deletes: deletedKeys });
      toast.success(
        `Saved ${upserts.length} change${upserts.length === 1 ? "" : "s"}` +
          (deletedKeys.length ? `, removed ${deletedKeys.length}` : ""),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  if (isPending) {
    return <EnvVarsTableSkeleton />;
  }

  const toolbar = (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1"
        onClick={addRow}
      >
        <Plus className="h-3.5 w-3.5" />
        New variable
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1"
        onClick={onReveal}
        disabled={reveal}
      >
        <Eye className="h-3.5 w-3.5" />
        {reveal ? "Revealed" : "Reveal all"}
      </Button>
      {onBulkPaste || renderBulkPaste ? (
        <Button
          variant="outline"
          size="sm"
          className="h-7"
          onClick={() => setBulkOpen((b) => !b)}
        >
          {bulkOpen ? "Cancel bulk" : "Bulk paste"}
        </Button>
      ) : null}
    </div>
  );

  return (
    <section>
      <SectionHeader title={title} count={drafts.length} actions={toolbar} />

      {bulkOpen && renderBulkPaste
        ? renderBulkPaste(() => setBulkOpen(false))
        : null}

      {bulkOpen && !renderBulkPaste && onBulkPaste ? (
        <BulkPasteBox
          onApplied={() => setBulkOpen(false)}
          onBulkPaste={onBulkPaste}
        />
      ) : null}

      {drafts.length === 0 ? (
        <EmptyState title={emptyMessage} />
      ) : (
        <div className="env-table">
          {drafts.map((d) => (
            <EnvRow
              key={d.rowId}
              draft={d}
              onPatch={(p) => patch(d.rowId, p)}
              onRemove={() => removeRow(d.rowId)}
              onReveal={onReveal}
            />
          ))}
        </div>
      )}

      <div className="border-border/60 mt-4 flex items-center justify-between border-t pt-3">
        <p className="text-muted-foreground text-[11.5px]">
          {dirty ? "Unsaved changes" : "All saved"}
        </p>
        <Button
          size="sm"
          className="h-8"
          onClick={() => void save()}
          disabled={isSaving || !dirty}
        >
          {isSaving ? "Saving..." : "Save"}
        </Button>
      </div>
    </section>
  );
}

function BulkPasteBox({
  onApplied,
  onBulkPaste,
}: {
  onApplied: () => void;
  onBulkPaste: (body: BulkPasteBody) => Promise<BulkPasteResult>;
}) {
  const [text, setText] = useState("");
  const [isSecret, setIsSecret] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function apply() {
    if (!text.trim()) {
      toast.error("Paste at least one KEY=value line");
      return;
    }
    setSubmitting(true);
    try {
      const res = await onBulkPaste({ text, isSecret });
      toast.success(
        `Added ${res.added.length}, updated ${res.updated.length}, unchanged ${res.unchanged.length}`,
      );
      setText("");
      onApplied();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk paste failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-card mb-3 space-y-2 rounded-lg border p-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"KEY=value\nANOTHER=something"}
        className="bg-background border-input min-h-[140px] w-full rounded border px-2 py-1.5 font-mono text-[12px]"
      />
      <div className="flex items-center justify-between gap-2">
        <label className="text-muted-foreground flex items-center gap-1.5 text-[11.5px]">
          <input
            type="checkbox"
            checked={isSecret}
            onChange={(e) => setIsSecret(e.target.checked)}
          />
          Treat pasted values as secret
        </label>
        <Button
          size="sm"
          className="h-7"
          onClick={() => void apply()}
          disabled={submitting}
        >
          {submitting ? "Applying..." : "Apply"}
        </Button>
      </div>
    </div>
  );
}
