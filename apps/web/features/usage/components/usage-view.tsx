"use client";

import { METER_STATUS } from "@aliturki/stackberth-common/constants";
import type {
  MeterView,
  WorkspaceUsage,
} from "@aliturki/stackberth-common/schemas";
import { Gauge } from "lucide-react";
import { EmptyState } from "@/components/page/empty-state";
import { formatMeterAmount, formatMeterValue } from "../format";
import { useUsage } from "../hooks/use-usage";
import { METER_KIND_LABEL } from "../labels";
import { SpendCaps } from "./spend-caps";
import { UsageDonut } from "./usage-donut";
import { type RingTone, UsageRing } from "./usage-ring";

type RingModel = {
  key: string;
  label: string;
  value: string;
  unit?: string;
  pct: number | null;
  tone: RingTone;
  sub?: string;
};

// Map a meter to a ring: the amount used in the center, the ring filled by its
// progress. The limit is never surfaced - a capped meter shows progress, an
// uncapped one just the amount, an un-sourced one a muted "not yet metered".
function toRing(meter: MeterView): RingModel {
  const label = METER_KIND_LABEL[meter.kind];
  if (meter.state === "unmetered") {
    return {
      key: meter.kind,
      label,
      value: "-",
      pct: null,
      tone: "muted",
      sub: "not yet metered",
    };
  }
  const { value, unit } = formatMeterValue(meter.used, meter.unit);
  const capped = meter.limit !== null;
  return {
    key: meter.kind,
    label,
    value,
    unit,
    pct: capped ? meter.pct : null,
    tone: meter.status === METER_STATUS.ok ? "accent" : "warn",
  };
}

export function UsageView({ initialData }: { initialData: WorkspaceUsage }) {
  const { data } = useUsage(initialData);
  const usage = data ?? initialData;

  if (!usage.plan) {
    return (
      <EmptyState
        icon={Gauge}
        title="Usage is being set up"
        description="Your workspace is still being provisioned. Usage will appear here once it is ready."
      />
    );
  }

  const rings = usage.meters.map(toRing);
  const total = usage.byApp.reduce((sum, app) => sum + app.used, 0);
  const totalFmt = formatMeterValue(total, "vcpu-hour");
  const segments = usage.byApp.map((app) => ({
    id: app.appId,
    label: app.appSlug,
    amount: formatMeterAmount(app.used, app.unit),
    pct: app.pct,
  }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-2">
        <h2 className="font-medium text-[12px] text-muted-foreground">
          Usage this window
        </h2>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-3 rounded-md border p-4">
          {rings.map((ring) => (
            <UsageRing
              key={ring.key}
              label={ring.label}
              value={ring.value}
              unit={ring.unit}
              pct={ring.pct}
              tone={ring.tone}
              sub={ring.sub}
            />
          ))}
        </div>
      </section>

      {usage.byApp.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-medium text-[12px] text-muted-foreground">
            Usage by app
          </h2>
          <UsageDonut
            segments={segments}
            centerValue={totalFmt.value}
            centerUnit={totalFmt.unit}
          />
        </section>
      ) : null}

      <div className="lg:col-span-2">
        <SpendCaps meters={usage.meters} caps={usage.spendCaps} />
      </div>
    </div>
  );
}
