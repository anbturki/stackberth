"use client";

import {
  NETWORK_SCOPES,
  type Service,
} from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { updateService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export function ServiceScaleToZeroCard({ service }: { service: Service }) {
  const [enabled, setEnabled] = useState(service.scaleToZero);
  const [saving, setSaving] = useState(false);
  const isPublic = service.networkScope === NETWORK_SCOPES.PUBLIC;

  async function change(next: boolean) {
    if (next === enabled || saving) return;
    const prev = enabled;
    setEnabled(next);
    setSaving(true);
    try {
      const res = await updateService(service.id, { scaleToZero: next });
      if (res.error) {
        setEnabled(prev);
        toast.error(extractApiError(res.error));
        return;
      }
      toast.success("Scale-to-zero saved. Applies on the next deploy.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card card-pad">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold">Scale to zero</div>
          <p className="field-hint">
            Idle the app down to zero instances and wake it on the next request.
            The first request after idling waits a few seconds for an instance
            to start.
          </p>
        </div>
        <Switch
          checked={enabled}
          onCheckedChange={change}
          disabled={saving || (!isPublic && !enabled)}
        />
      </div>
      {!isPublic && (
        <p className="field-hint mt-2">
          Available only for public apps: the app wakes on inbound HTTP traffic.
        </p>
      )}
    </div>
  );
}
