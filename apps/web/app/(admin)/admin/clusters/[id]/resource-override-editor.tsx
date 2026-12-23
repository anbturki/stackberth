"use client";

import {
  type ResourceOverrides,
  resourceOverridesSchema,
} from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { updateClusterResourceOverrides } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

interface Props {
  clusterId: string;
  initial: ResourceOverrides | null;
}

const PLACEHOLDER = `{
  "controlPlane": {
    "memoryLimit": "2Gi"
  }
}`;

export function ResourceOverrideEditor({ clusterId, initial }: Props) {
  const [draft, setDraft] = useState(
    initial ? JSON.stringify(initial, null, 2) : "",
  );
  const [busy, setBusy] = useState(false);

  async function onSave() {
    let parsed: ResourceOverrides | null;
    const trimmed = draft.trim();
    if (trimmed === "" || trimmed === "null") {
      parsed = null;
    } else {
      try {
        const raw: unknown = JSON.parse(trimmed);
        const result = resourceOverridesSchema.safeParse(raw);
        if (!result.success) {
          toast.error(`Schema error: ${result.error.message}`);
          return;
        }
        parsed = result.data;
      } catch (err) {
        toast.error(
          `Invalid JSON: ${err instanceof Error ? err.message : err}`,
        );
        return;
      }
    }
    setBusy(true);
    try {
      const res = await updateClusterResourceOverrides(clusterId, parsed);
      if (res.error) {
        toast.error(extractApiError(res.error));
        return;
      }
      toast.success("overrides saved; cluster re-applying");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Resource overrides</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          JSON merged onto the tier template. Empty or `null` clears the
          override. Schema lives in `@aliturki/stackberth-common/schemas`
          (resourceOverridesSchema).
        </p>
        <Textarea
          rows={10}
          spellCheck={false}
          placeholder={PLACEHOLDER}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="font-mono text-xs"
        />
        <Button onClick={onSave} disabled={busy}>
          {busy ? "Saving..." : "Save overrides"}
        </Button>
      </CardContent>
    </Card>
  );
}
