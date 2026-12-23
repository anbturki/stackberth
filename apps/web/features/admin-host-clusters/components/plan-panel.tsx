"use client";

import {
  CAPACITY_AUTOSIZE_MODES,
  type CapacityAutosizeMode,
} from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_TIER,
  type ClusterTier,
  type ResolvedNamespacePlan,
  type ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { Loader2, Pencil, SlidersHorizontal } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  type CapacityReconcileResult,
  reconcileCapacityAction,
  updateHostClusterAction,
} from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type CapacityChange = CapacityReconcileResult["changes"][number];

const TIER_LABEL: Record<ClusterTier, string> = {
  [CLUSTER_TIER.HOBBY]: "Hobby",
  [CLUSTER_TIER.PRO]: "Pro",
  [CLUSTER_TIER.DEDICATED]: "Dedicated",
};

// dedicated has no provisioner yet (TIER_SPECS[DEDICATED] === null); the server
// rejects it, so it is not an offered option here.
const SETTABLE_TIERS: ClusterTier[] = [CLUSTER_TIER.HOBBY, CLUSTER_TIER.PRO];

const AUTOSIZE_LABEL: Record<CapacityAutosizeMode, string> = {
  off: "Off",
  recommend: "Recommend only",
  apply: "Apply automatically",
};

type OverrideDraft = {
  cpCpuRequest: string;
  cpMemoryRequest: string;
  cpMemoryLimit: string;
  wlCpuLimit: string;
  wlMemoryLimit: string;
  wlPods: string;
  wlPvcs: string;
  wlStorage: string;
};

function draftFromOverrides(o: ResourceOverrides | null): OverrideDraft {
  return {
    cpCpuRequest: o?.controlPlane?.cpuRequest ?? "",
    cpMemoryRequest: o?.controlPlane?.memoryRequest ?? "",
    cpMemoryLimit: o?.controlPlane?.memoryLimit ?? "",
    wlCpuLimit: o?.workload?.cpuLimit ?? "",
    wlMemoryLimit: o?.workload?.memoryLimit ?? "",
    wlPods: o?.workload?.pods != null ? String(o.workload.pods) : "",
    wlPvcs: o?.workload?.pvcs != null ? String(o.workload.pvcs) : "",
    wlStorage: o?.workload?.storage ?? "",
  };
}

// Empty inputs mean "inherit the tier default", so they are dropped; a group
// with no set fields is omitted entirely, and an all-empty draft clears the
// overrides (null) so the row falls back to pure tier sizing.
function overridesFromDraft(d: OverrideDraft): ResourceOverrides | null {
  const controlPlane: NonNullable<ResourceOverrides["controlPlane"]> = {};
  if (d.cpCpuRequest.trim()) controlPlane.cpuRequest = d.cpCpuRequest.trim();
  if (d.cpMemoryRequest.trim())
    controlPlane.memoryRequest = d.cpMemoryRequest.trim();
  if (d.cpMemoryLimit.trim()) controlPlane.memoryLimit = d.cpMemoryLimit.trim();

  const workload: NonNullable<ResourceOverrides["workload"]> = {};
  if (d.wlCpuLimit.trim()) workload.cpuLimit = d.wlCpuLimit.trim();
  if (d.wlMemoryLimit.trim()) workload.memoryLimit = d.wlMemoryLimit.trim();
  if (d.wlPods.trim()) workload.pods = Number(d.wlPods);
  if (d.wlPvcs.trim()) workload.pvcs = Number(d.wlPvcs);
  if (d.wlStorage.trim()) workload.storage = d.wlStorage.trim();

  const out: ResourceOverrides = {};
  if (Object.keys(controlPlane).length > 0) out.controlPlane = controlPlane;
  if (Object.keys(workload).length > 0) out.workload = workload;
  return Object.keys(out).length > 0 ? out : null;
}

export function PlanPanel({
  id,
  displayName,
  tier,
  capacityAutosizeMode,
  resourceOverrides,
  resolvedPlan,
}: {
  id: string;
  displayName: string;
  tier: ClusterTier;
  capacityAutosizeMode: CapacityAutosizeMode;
  resourceOverrides: ResourceOverrides | null;
  resolvedPlan: ResolvedNamespacePlan | null;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const hasOverrides = resourceOverrides != null;

  return (
    <section className="bg-card space-y-4 rounded-lg border p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold">Resource plan</h2>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground gap-1.5"
          onClick={() => setEditOpen(true)}
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit plan
        </Button>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
        <PlanRow label="Tier" value={TIER_LABEL[tier]} />
        <PlanRow
          label="Autosize"
          value={AUTOSIZE_LABEL[capacityAutosizeMode]}
        />
        <PlanRow
          label="Overrides"
          value={
            hasOverrides ? (
              <span className="inline-flex items-center gap-1">
                <SlidersHorizontal className="h-3 w-3" /> custom
              </span>
            ) : (
              <span className="text-muted-foreground">tier defaults</span>
            )
          }
        />
        {resolvedPlan ? (
          <>
            <PlanRow
              label="Quota CPU (requests)"
              value={resolvedPlan.quota.requestsCpu}
            />
            <PlanRow
              label="Quota memory"
              value={resolvedPlan.quota.requestsMemory}
            />
            <PlanRow label="Max pods" value={String(resolvedPlan.quota.pods)} />
            <PlanRow
              label="Max volumes"
              value={String(resolvedPlan.quota.pvcs)}
            />
            <PlanRow
              label="Quota storage"
              value={resolvedPlan.quota.requestsStorage}
            />
            <PlanRow
              label="Per-container ceiling"
              value={`${resolvedPlan.container.maxCpu} CPU / ${resolvedPlan.container.maxMemory}`}
            />
          </>
        ) : (
          <PlanRow
            label="Envelope"
            value={
              <span className="text-muted-foreground">
                unsized (dedicated provisioner not built)
              </span>
            }
          />
        )}
      </dl>

      <ReconcileControls id={id} />

      <EditPlanDialog
        id={id}
        displayName={displayName}
        tier={tier}
        capacityAutosizeMode={capacityAutosizeMode}
        resourceOverrides={resourceOverrides}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </section>
  );
}

function ReconcileControls({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"dry" | "apply" | null>(null);
  const [result, setResult] = useState<CapacityReconcileResult | null>(null);

  const run = (dryRun: boolean) => {
    setMode(dryRun ? "dry" : "apply");
    startTransition(async () => {
      const res = await reconcileCapacityAction(id, dryRun);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setResult(res.data);
      const n = res.data.changes.length;
      if (dryRun) {
        toast.success(
          n === 0 ? "already right-sized" : `${n} change(s) proposed`,
        );
      } else {
        toast.success(
          `applied ${res.data.applied}, ${res.data.resizeFailed} failed`,
        );
      }
    });
  };

  return (
    <div className="space-y-2 border-t border-border/50 pt-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[12.5px] font-semibold">Capacity</div>
          <p className="text-muted-foreground text-[11.5px]">
            Scan running apps and right-size CPU requests / memory limits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => run(true)}
          >
            {pending && mode === "dry" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            Dry run
          </Button>
          <Button
            size="sm"
            disabled={pending || (result?.changes.length ?? 0) === 0}
            onClick={() => run(false)}
          >
            {pending && mode === "apply" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            Apply
          </Button>
        </div>
      </div>

      {result ? (
        <div className="bg-muted/40 rounded-md border p-2.5 text-[11.5px]">
          <div className="text-muted-foreground mb-1.5">
            scanned {result.scanned} · {result.changes.length} change(s)
            {result.dryRun ? " (dry run)" : ` · applied ${result.applied}`}
          </div>
          {result.changes.length === 0 ? (
            <div className="text-muted-foreground">
              everything is already right-sized.
            </div>
          ) : (
            <ul className="space-y-1">
              {result.changes.map((c: CapacityChange) => (
                <li
                  key={`${c.serviceId}-${c.container}`}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="font-mono">
                    {c.slug}
                    <span className="text-muted-foreground">
                      {" "}
                      / {c.container}
                    </span>
                  </span>
                  <span className="font-mono">
                    {c.patch.cpu != null ? (
                      <>
                        cpu {c.from.cpu ?? "-"} → {c.patch.cpu}{" "}
                      </>
                    ) : null}
                    {c.patch.memory != null ? (
                      <>
                        mem {c.from.memory ?? "-"} → {c.patch.memory}
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function EditPlanDialog({
  id,
  displayName,
  tier,
  capacityAutosizeMode,
  resourceOverrides,
  open,
  onOpenChange,
}: {
  id: string;
  displayName: string;
  tier: ClusterTier;
  capacityAutosizeMode: CapacityAutosizeMode;
  resourceOverrides: ResourceOverrides | null;
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [nextTier, setNextTier] = useState<ClusterTier>(tier);
  const [nextMode, setNextMode] =
    useState<CapacityAutosizeMode>(capacityAutosizeMode);
  const [draft, setDraft] = useState<OverrideDraft>(
    draftFromOverrides(resourceOverrides),
  );

  const reset = () => {
    setNextTier(tier);
    setNextMode(capacityAutosizeMode);
    setDraft(draftFromOverrides(resourceOverrides));
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && pending) return;
    onOpenChange(next);
    if (next) reset();
  };

  const submit = () => {
    startTransition(async () => {
      const res = await updateHostClusterAction(id, {
        displayName,
        tier: nextTier,
        capacityAutosizeMode: nextMode,
        resourceOverrides: overridesFromDraft(draft),
      });
      if (res.ok) {
        toast.success("plan updated");
        onOpenChange(false);
      } else {
        toast.error(res.message);
      }
    });
  };

  const set = (k: keyof OverrideDraft) => (v: string) =>
    setDraft((d) => ({ ...d, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit resource plan</DialogTitle>
          <DialogDescription>
            Tier sets the namespace envelope; overrides tune individual ceilings
            (blank inherits the tier default). Changes apply to the tenant's
            live ResourceQuota + LimitRange on the next reconcile.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select
                value={nextTier}
                onValueChange={(v) => setNextTier(v as ClusterTier)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SETTABLE_TIERS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIER_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Autosize</Label>
              <Select
                value={nextMode}
                onValueChange={(v) => setNextMode(v as CapacityAutosizeMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CAPACITY_AUTOSIZE_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {AUTOSIZE_LABEL[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wide">
              Workload overrides
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <OverrideInput
                label="Max CPU (limit)"
                placeholder="e.g. 8"
                value={draft.wlCpuLimit}
                onChange={set("wlCpuLimit")}
              />
              <OverrideInput
                label="Max memory"
                placeholder="e.g. 16Gi"
                value={draft.wlMemoryLimit}
                onChange={set("wlMemoryLimit")}
              />
              <OverrideInput
                label="Max pods"
                placeholder="e.g. 40"
                value={draft.wlPods}
                onChange={set("wlPods")}
              />
              <OverrideInput
                label="Max volumes"
                placeholder="e.g. 10"
                value={draft.wlPvcs}
                onChange={set("wlPvcs")}
              />
              <OverrideInput
                label="Storage"
                placeholder="e.g. 50Gi"
                value={draft.wlStorage}
                onChange={set("wlStorage")}
              />
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wide">
              Control-plane overrides
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <OverrideInput
                label="CPU request"
                placeholder="e.g. 200m"
                value={draft.cpCpuRequest}
                onChange={set("cpCpuRequest")}
              />
              <OverrideInput
                label="Memory request"
                placeholder="e.g. 512Mi"
                value={draft.cpMemoryRequest}
                onChange={set("cpMemoryRequest")}
              />
              <OverrideInput
                label="Memory limit"
                placeholder="e.g. 4Gi"
                value={draft.cpMemoryLimit}
                onChange={set("cpMemoryLimit")}
              />
            </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={pending}>
            {pending ? "Saving..." : "Save plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OverrideInput({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-[11.5px]">{label}</Label>
      <Input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function PlanRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-1.5 last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground font-mono">{value}</dd>
    </div>
  );
}
