"use client";

import type { ServiceEnvChangeStrategy } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { toast } from "sonner";
import { SectionHeader } from "@/components/page/section";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

// Vercel/Railway both default to auto-redeploy on env change; `manual`
// matches the Render-style explicit-deploy preference.
const STRATEGIES: {
  value: ServiceEnvChangeStrategy;
  label: string;
  hint: string;
}[] = [
  {
    value: "redeploy",
    label: "Auto-redeploy",
    hint: "Same image, refreshed env values. Fast (~30s).",
  },
  {
    value: "rebuild",
    label: "Auto-rebuild",
    hint: "New build at branch HEAD. Slow (~minutes). Bakes build-scope vars.",
  },
  {
    value: "manual",
    label: "Manual",
    hint: "Don't auto-trigger. You click Deploy when you want changes to apply.",
  },
];

export function EnvChangeStrategyCard({
  serviceId,
  initialStrategy,
}: {
  serviceId: string;
  initialStrategy: ServiceEnvChangeStrategy;
}) {
  const [strategy, setStrategy] =
    useState<ServiceEnvChangeStrategy>(initialStrategy);
  const [saving, setSaving] = useState(false);

  async function onChange(next: ServiceEnvChangeStrategy) {
    const prev = strategy;
    setStrategy(next);
    setSaving(true);
    const { error } = await updateService(serviceId, {
      envChangeStrategy: next,
    });
    setSaving(false);
    if (error) {
      setStrategy(prev);
      toast.error(extractApiError(error));
      return;
    }
    toast.success(
      `On env change: ${STRATEGIES.find((s) => s.value === next)?.label}`,
    );
  }

  const activeHint = STRATEGIES.find((s) => s.value === strategy)?.hint;

  return (
    <section>
      <SectionHeader title="On change" />
      <div className="bg-card flex flex-wrap items-center gap-3 rounded-lg border p-4">
        <Label className="text-[13px]">Strategy</Label>
        <Select
          value={strategy}
          onValueChange={(v) => void onChange(v as ServiceEnvChangeStrategy)}
          disabled={saving}
        >
          <SelectTrigger className="h-8 w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STRATEGIES.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {activeHint && (
          <span className="text-muted-foreground text-[11.5px]">
            {activeHint}
          </span>
        )}
      </div>
    </section>
  );
}
