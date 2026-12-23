"use client";

import { Lock, Plus, Unlock, X } from "lucide-react";
import { useMemo, useState } from "react";
import { AddVariables, type EnvVarEntry } from "@/components/add-variables";
import { CollapsibleSection } from "@/components/form/collapsible-section";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  entries: EnvVarEntry[];
  onChange: (next: EnvVarEntry[]) => void;
  onToast: (message: string) => void;
}

// Optional env vars set at create time. Each row carries a secret flag, applied
// when the service is created (see new-app-page). The AddVariables draft card
// owns entry + paste; this section owns the committed list. Collapsed by
// default - most first deploys don't need any.
export function EnvVarsSection({ entries, onChange, onToast }: Props) {
  const [adding, setAdding] = useState(false);
  const existingKeys = useMemo(
    () => new Set(entries.map((e) => e.key.toUpperCase())),
    [entries],
  );

  const commit = (rows: EnvVarEntry[]) => {
    onChange([...entries, ...rows]);
    setAdding(false);
  };
  const remove = (key: string) =>
    onChange(entries.filter((e) => e.key !== key));
  const toggleSecret = (key: string) =>
    onChange(
      entries.map((e) => (e.key === key ? { ...e, secret: !e.secret } : e)),
    );

  return (
    <CollapsibleSection
      defaultOpen={entries.length > 0}
      label={
        <span className="flex items-center gap-2">
          Environment variables
          {entries.length > 0 ? (
            <span className="bg-secondary text-muted-foreground rounded-full border px-1.5 font-mono text-[10.5px]">
              {entries.length}
            </span>
          ) : null}
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        {entries.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            {entries.map((e) => (
              <div key={e.key} className="flex items-center gap-2 text-[12px]">
                <span className="flex-1 truncate font-mono font-medium">
                  {e.key}
                </span>
                <span className="text-muted-foreground flex-1 truncate font-mono">
                  {e.secret ? "••••••••" : e.value || " "}
                </span>
                <button
                  type="button"
                  onClick={() => toggleSecret(e.key)}
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium",
                    e.secret
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "text-muted-foreground",
                  )}
                >
                  {e.secret ? (
                    <Lock className="size-3" />
                  ) : (
                    <Unlock className="size-3" />
                  )}
                  {e.secret ? "secret" : "plain"}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive size-7 shrink-0"
                  onClick={() => remove(e.key)}
                  aria-label={`Remove ${e.key}`}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        {adding ? (
          <AddVariables
            existingKeys={existingKeys}
            onAdd={commit}
            onCancel={() => setAdding(false)}
            onToast={onToast}
          />
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => setAdding(true)}
          >
            <Plus className="size-3" />
            Add variable
          </Button>
        )}
      </div>
    </CollapsibleSection>
  );
}
