"use client";

import {
  NETWORK_SCOPES,
  type NetworkScope,
  type Service,
} from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { FormSelect } from "@/components/forms/form-select";
import { updateService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { NETWORK_SCOPE_OPTIONS } from "../labels";

const SCOPE_HINT: Record<NetworkScope, string> = {
  [NETWORK_SCOPES.PUBLIC]:
    "Reachable at a public hostname over HTTPS. Changes apply on the next deploy.",
  [NETWORK_SCOPES.PROJECT]:
    "Reachable only from apps in this project. Changes apply on the next deploy.",
  [NETWORK_SCOPES.WORKSPACE]:
    "Reachable from anything in your workspace. Changes apply on the next deploy.",
};

export function ServiceVisibilityCard({ service }: { service: Service }) {
  const [scope, setScope] = useState<NetworkScope>(service.networkScope);
  const [saving, setSaving] = useState(false);

  async function change(next: NetworkScope) {
    if (next === scope || saving) return;
    const prev = scope;
    setScope(next);
    setSaving(true);
    try {
      const res = await updateService(service.id, { networkScope: next });
      if (res.error) {
        setScope(prev);
        toast.error(extractApiError(res.error));
        return;
      }
      toast.success("Network scope saved. Applies on the next deploy.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card card-pad">
      <div className="mb-2.5 text-[12.5px] font-semibold">Network scope</div>
      <FormSelect
        value={scope}
        onValueChange={(v) => change(v as NetworkScope)}
        options={NETWORK_SCOPE_OPTIONS.map((o) => ({
          value: o.value,
          label: o.label,
        }))}
      />
      <p className="field-hint">{SCOPE_HINT[scope]}</p>
    </div>
  );
}
