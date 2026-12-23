"use client";

import {
  METER_KIND_UNITS,
  type MeterKind,
} from "@aliturki/stackberth-common/constants";
import type {
  MeterView,
  SpendCapView,
} from "@aliturki/stackberth-common/schemas";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormError } from "@/components/forms/form-error";
import { Badge } from "@/components/ui/badge";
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
import { Switch } from "@/components/ui/switch";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { formatInInputUnit, METER_INPUT_UNIT } from "../format";
import { useRemoveSpendCap, useSetSpendCap } from "../hooks/use-spend-cap";
import { METER_KIND_LABEL } from "../labels";

// The number is typed in the meter's stable input unit; the schema value is
// converted to the canonical unit on submit (matching MeterView.limit / the API).
const spendCapFormSchema = z.object({
  meterKind: z.enum(
    Object.keys(METER_KIND_UNITS) as [MeterKind, ...MeterKind[]],
  ),
  capValue: z.number().positive(),
  pauseAtCap: z.boolean(),
});

function inputUnitFor(kind: MeterKind) {
  return METER_INPUT_UNIT[METER_KIND_UNITS[kind]];
}

// Editing an existing cap locks the meter; creating picks the first metered kind.
function SpendCapDialog({
  open,
  onOpenChange,
  meteredKinds,
  editing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meteredKinds: MeterKind[];
  editing: SpendCapView | null;
}) {
  const set = useSetSpendCap();
  const initialKind = editing?.meterKind ?? meteredKinds[0];
  const form = useZodForm(spendCapFormSchema, {
    defaultValues: {
      meterKind: initialKind,
      capValue: editing
        ? editing.capAmount / inputUnitFor(editing.meterKind).perCanonical
        : undefined,
      pauseAtCap: editing?.pauseAtCap ?? false,
    },
  });
  const meterKind = form.watch("meterKind");
  const unit = inputUnitFor(meterKind);
  const capError = form.formState.errors.capValue;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit spend cap" : "Set spend cap"}
          </DialogTitle>
          <DialogDescription>
            A cap is your own ceiling on a meter. You are alerted at 50/75/100%.
            We check usage every few minutes.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              await set.mutateAsync({
                meterKind: values.meterKind,
                capAmount:
                  values.capValue * inputUnitFor(values.meterKind).perCanonical,
                pauseAtCap: values.pauseAtCap,
              });
              toast.success("Spend cap saved.");
              onOpenChange(false);
            } catch (err) {
              form.setError("root", {
                message: err instanceof Error ? err.message : "Save failed",
              });
            }
          })}
        >
          <div className="space-y-1.5">
            <Label>Meter</Label>
            <Controller
              control={form.control}
              name="meterKind"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!!editing}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {meteredKinds.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {METER_KIND_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Cap ({unit.label})</Label>
            <Input
              type="number"
              min={0}
              step="any"
              {...form.register("capValue", {
                setValueAs: (v) =>
                  v === "" || v == null ? Number.NaN : Number(v),
              })}
            />
            {capError ? (
              <p className="text-destructive text-[12px]">
                Enter a cap greater than zero.
              </p>
            ) : null}
          </div>
          <Controller
            control={form.control}
            name="pauseAtCap"
            render={({ field }) => (
              <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                <div className="space-y-0.5">
                  <Label>Pause my apps at the cap</Label>
                  <p className="text-muted-foreground text-[12px]">
                    Off: alerts only. On: your apps are stopped when the cap is
                    reached, until the window resets or you raise the cap.
                  </p>
                </div>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </div>
            )}
          />
          <FormError message={form.formState.errors.root?.message} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={set.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={set.isPending}>
              {set.isPending ? "Saving..." : "Save cap"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SpendCapCard({
  cap,
  onEdit,
}: {
  cap: SpendCapView;
  onEdit: () => void;
}) {
  const remove = useRemoveSpendCap();
  const fill = Math.min(100, cap.pct);
  const over = cap.pct >= 100;
  return (
    <li className="space-y-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onEdit}
          className="font-medium text-[12px] hover:underline"
        >
          {METER_KIND_LABEL[cap.meterKind]}
        </button>
        <div className="flex items-center gap-1.5">
          <Badge variant={cap.pauseAtCap ? "default" : "outline"}>
            {cap.pauseAtCap ? "Pauses at cap" : "Alerts only"}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Remove cap"
            disabled={remove.isPending}
            onClick={async () => {
              try {
                await remove.mutateAsync(cap.meterKind);
                toast.success("Spend cap removed.");
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Remove failed",
                );
              }
            }}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={over ? "h-full bg-warn" : "h-full bg-primary"}
          style={{ width: `${fill}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>
          {formatInInputUnit(cap.used, cap.unit)} /{" "}
          {formatInInputUnit(cap.capAmount, cap.unit)}
        </span>
        <span className={over ? "text-warn" : undefined}>{cap.pct}%</span>
      </div>
    </li>
  );
}

export function SpendCaps({
  meters,
  caps,
}: {
  meters: MeterView[];
  caps: SpendCapView[];
}) {
  const [editing, setEditing] = useState<SpendCapView | null>(null);
  const [open, setOpen] = useState(false);
  const meteredKinds = meters
    .filter((m) => m.state === "metered")
    .map((m) => m.kind);

  function openFor(cap: SpendCapView | null) {
    setEditing(cap);
    setOpen(true);
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-[12px] text-muted-foreground">
          Spend caps
        </h2>
        <Button
          variant="outline"
          size="sm"
          disabled={meteredKinds.length === 0}
          onClick={() => openFor(null)}
        >
          <Plus className="size-3.5" />
          Set cap
        </Button>
      </div>
      {caps.length === 0 ? (
        <p className="rounded-md border p-4 text-[12px] text-muted-foreground">
          No spend caps. Set your own ceiling on a meter to be alerted at
          50/75/100% - and optionally pause your apps when it is reached.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {caps.map((cap) => (
            <SpendCapCard
              key={cap.meterKind}
              cap={cap}
              onEdit={() => openFor(cap)}
            />
          ))}
        </ul>
      )}
      {open ? (
        <SpendCapDialog
          open={open}
          onOpenChange={setOpen}
          meteredKinds={meteredKinds}
          editing={editing}
        />
      ) : null}
    </section>
  );
}
