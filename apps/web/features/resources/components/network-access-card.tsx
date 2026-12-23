"use client";

import {
  type ManagedService,
  NETWORK_SCOPES,
  type NetworkScope,
} from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { FormSelect } from "@/components/forms/form-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { updateManagedService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { NETWORK_SCOPE_OPTIONS } from "../labels";

export function NetworkAccessCard({
  resource,
  onSaved,
}: {
  resource: ManagedService;
  onSaved?: (next: ManagedService) => void;
}) {
  const [scope, setScope] = useState<NetworkScope>(resource.networkScope);
  const [saving, setSaving] = useState(false);
  const dirty = scope !== resource.networkScope;

  async function onSave() {
    setSaving(true);
    try {
      const res = await updateManagedService(resource.id, {
        networkScope: scope,
      });
      if (res.error) {
        toast.error(extractApiError(res.error));
        return;
      }
      toast.success(
        scope === NETWORK_SCOPES.PUBLIC
          ? "Public endpoint requested; the address appears in Credentials once assigned"
          : scope === NETWORK_SCOPES.WORKSPACE
            ? "Reachable from anything in your workspace"
            : "Reachable only within this project",
      );
      if (res.data && onSaved) onSaved(res.data as ManagedService);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Network scope</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FormSelect
          label="Reachability"
          value={scope}
          onValueChange={(v) => setScope(v as NetworkScope)}
          options={NETWORK_SCOPE_OPTIONS}
        />
        <div className="flex justify-end">
          <Button size="sm" onClick={onSave} disabled={!dirty || saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
