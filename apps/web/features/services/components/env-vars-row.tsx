"use client";

import type {
  ServiceEnvVarScope,
  ServiceEnvVarSource,
} from "@aliturki/stackberth-common/schemas";
import { Copy, Lock, SlidersHorizontal, Trash2, Unlock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ACTION_MENU_ENTRY, ActionMenu } from "@/components/action-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type Draft = {
  rowId: string;
  persistedId: string | null;
  key: string;
  value: string;
  isSecret: boolean;
  scope: ServiceEnvVarScope;
  valueDirty: boolean;
  revealed: boolean;
  source: ServiceEnvVarSource;
};

function isLockedSource(source: ServiceEnvVarSource): boolean {
  return source !== "user";
}

export const SCOPES: { value: ServiceEnvVarScope; label: string }[] = [
  { value: "runtime", label: "Runtime" },
  { value: "build", label: "Build" },
  { value: "both", label: "Both" },
];

const MASK = "••••••••••••";

export function EnvRow({
  draft,
  onPatch,
  onRemove,
  onReveal,
}: {
  draft: Draft;
  onPatch: (p: Partial<Draft>) => void;
  onRemove: () => void;
  onReveal: () => void;
}) {
  const machineOwned = isLockedSource(draft.source);
  const isNew = draft.persistedId === null;
  const [editing, setEditing] = useState(isNew);
  const masked = draft.isSecret && !draft.revealed && !isNew;

  function startEdit() {
    // Reveal first so the editable field holds the real secret, not a mask.
    if (draft.isSecret && !draft.revealed) onReveal();
    setEditing(true);
  }

  async function copyValue() {
    if (draft.isSecret && !draft.revealed) {
      onReveal();
      toast.message("Revealing secret - copy again once shown");
      return;
    }
    await navigator.clipboard.writeText(draft.value ?? "");
    toast.success(`Copied ${draft.key || "value"}`);
  }

  return (
    <div className="env-row">
      <span className="env-key">
        {draft.isSecret && <Lock className="faint size-3" />}
        {isNew ? (
          <Input
            value={draft.key}
            onChange={(e) => onPatch({ key: e.target.value })}
            placeholder="MY_KEY"
            disabled={machineOwned}
            className="h-7 font-mono text-[12px]"
          />
        ) : (
          draft.key
        )}
        {isNew && <span className="env-inject">new</span>}
      </span>

      <span className="min-w-0">
        {editing ? (
          <Input
            value={draft.value}
            onChange={(e) =>
              onPatch({
                value: e.target.value,
                valueDirty: true,
                revealed: true,
              })
            }
            placeholder="value"
            disabled={machineOwned}
            className="h-7 font-mono text-[12px]"
          />
        ) : (
          <span className="env-val">{masked ? MASK : draft.value || ""}</span>
        )}
      </span>

      <span className="flex items-center gap-2 justify-self-end">
        {editing && !machineOwned ? (
          <>
            <ScopeSelect value={draft.scope} onChange={onPatch} />
            <SecretPill
              on={draft.isSecret}
              onToggle={() =>
                onPatch({ isSecret: !draft.isSecret, valueDirty: true })
              }
            />
          </>
        ) : null}

        {machineOwned ? (
          <span className="env-inject" title="Injected from a resource binding">
            <Lock className="size-3" />
            managed
          </span>
        ) : isNew ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onRemove}
            aria-label="Remove"
          >
            <Trash2 />
          </Button>
        ) : (
          <ActionMenu
            items={[
              {
                label: editing ? "Done editing" : "Edit value",
                icon: SlidersHorizontal,
                onSelect: () => (editing ? setEditing(false) : startEdit()),
              },
              {
                label: "Copy value",
                icon: Copy,
                onSelect: () => void copyValue(),
              },
              { kind: ACTION_MENU_ENTRY.SEPARATOR },
              {
                label: "Remove variable",
                icon: Trash2,
                danger: true,
                onSelect: onRemove,
              },
            ]}
          />
        )}
      </span>
    </div>
  );
}

function ScopeSelect({
  value,
  onChange,
}: {
  value: ServiceEnvVarScope;
  onChange: (p: Partial<Draft>) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) =>
        onChange({ scope: v as ServiceEnvVarScope, valueDirty: true })
      }
    >
      <SelectTrigger className="h-7 w-[88px] text-[11.5px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SCOPES.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SecretPill({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn("secret-pill", on && "on")}
      title={on ? "Secret - value is masked" : "Plain text"}
    >
      {on ? <Lock className="size-3" /> : <Unlock className="size-3" />}
      {on ? "secret" : "plain"}
    </button>
  );
}
