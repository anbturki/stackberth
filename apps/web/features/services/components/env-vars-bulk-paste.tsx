"use client";

import type { ServiceEnvVarScope } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useBulkPasteEnvVars } from "../hooks/use-env-vars";
import { SCOPES } from "./env-vars-row";

export function EnvVarsBulkPaste({
  serviceId,
  environmentId,
  onApplied,
}: {
  serviceId: string;
  environmentId: string | undefined;
  onApplied: () => void;
}) {
  const [text, setText] = useState("");
  const [isSecret, setIsSecret] = useState(true);
  const [scope, setScope] = useState<ServiceEnvVarScope>("runtime");
  const [error, setError] = useState<string | null>(null);
  const mutation = useBulkPasteEnvVars(serviceId);

  function submit() {
    if (!text.trim()) {
      setError("Paste at least one KEY=value line");
      return;
    }
    setError(null);
    mutation.mutate(
      { text, isSecret, scope, environmentId },
      {
        onSuccess: (result) => {
          const total =
            result.added.length +
            result.updated.length +
            result.unchanged.length;
          // The parser silently drops lines it can't read; a zero total means
          // nothing was valid. Keep the pasted text so the user can fix it.
          if (total === 0) {
            setError(
              "No valid KEY=value lines found. Blank lines and # comments are skipped - check the format and try again.",
            );
            return;
          }
          toast.success(
            `Added ${result.added.length}, updated ${result.updated.length}, unchanged ${result.unchanged.length}`,
          );
          setText("");
          onApplied();
        },
        onError: (e) => setError(e.message),
      },
    );
  }

  return (
    <div className="bg-card mb-3 space-y-2 rounded-lg border p-3">
      <Textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (error) setError(null);
        }}
        placeholder={
          "DATABASE_URL=postgres://...\nFEATURE_FLAG=true\n# comments and blank lines are skipped"
        }
        className="h-40 font-mono text-[11.5px]"
        aria-invalid={error ? true : undefined}
      />
      {error ? (
        <p className="text-destructive text-[11.5px]" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-[12.5px]">
          <input
            type="checkbox"
            checked={isSecret}
            onChange={(e) => setIsSecret(e.target.checked)}
          />
          Secret
        </label>
        <div className="flex items-center gap-2">
          <Label className="text-[12.5px]">Scope</Label>
          <Select
            value={scope}
            onValueChange={(v) => setScope(v as ServiceEnvVarScope)}
          >
            <SelectTrigger className="h-7 w-28">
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
        </div>
        <Button
          size="sm"
          className="h-7"
          onClick={submit}
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Applying..." : "Apply"}
        </Button>
      </div>
    </div>
  );
}
