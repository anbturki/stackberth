"use client";

import {
  METER_KINDS,
  type MeterKind,
} from "@aliturki/stackberth-common/constants";
import {
  limitIncreaseRequestInputSchema,
  type MeterView,
} from "@aliturki/stackberth-common/schemas";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { Textarea } from "@/components/ui/textarea";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { formatInInputUnit, METER_INPUT_UNIT } from "../format";
import { useRequestLimitIncrease } from "../hooks/use-request-limit-increase";
import { METER_KIND_LABEL } from "../labels";

// Sentinel for "no specific meter" - Select values must be strings, meterKind is
// nullable in the schema.
const GENERAL = "general";

// A metered meter that actually has a numeric cap to raise.
type CappedMeter = Extract<MeterView, { state: "metered" }> & { limit: number };

function isCapped(meter: MeterView | undefined): meter is CappedMeter {
  return !!meter && meter.state === "metered" && meter.limit !== null;
}

export function RequestLimitIncrease({ meters }: { meters: MeterView[] }) {
  const [open, setOpen] = useState(false);
  const request = useRequestLimitIncrease();
  const form = useZodForm(limitIncreaseRequestInputSchema, {
    defaultValues: { meterKind: null, requestedLimit: null, note: "" },
  });
  const noteError = form.formState.errors.note;
  const meterKind = form.watch("meterKind") as MeterKind | null;

  // The selected meter, only when it has a numeric limit to raise (AWS/GCP quota
  // pattern: current -> desired). Uncapped/unmetered meters collect just the note.
  const selected = meterKind
    ? meters.find((m) => m.kind === meterKind)
    : undefined;
  const capped = isCapped(selected) ? selected : undefined;
  const inputUnit = capped ? METER_INPUT_UNIT[capped.unit] : undefined;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <ArrowRight className="size-4" />
          Request limit increase
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request limit increase</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              // The number is typed in the meter's stable input unit; store it in
              // the canonical unit so it lines up with MeterView.limit.
              const requestedLimit =
                values.requestedLimit != null && inputUnit
                  ? values.requestedLimit * inputUnit.perCanonical
                  : null;
              await request.mutateAsync({
                meterKind: values.meterKind ?? null,
                requestedLimit,
                note: values.note,
              });
              toast.success("Request sent - our team will follow up.");
              form.reset();
              setOpen(false);
            } catch (err) {
              form.setError("root", {
                message: err instanceof Error ? err.message : "Request failed",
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
                  value={field.value ?? GENERAL}
                  onValueChange={(v) => {
                    field.onChange(v === GENERAL ? null : v);
                    form.setValue("requestedLimit", null);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={GENERAL}>General request</SelectItem>
                    {METER_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {METER_KIND_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          {capped && inputUnit ? (
            <div className="space-y-1.5">
              <Label>Requested new limit ({inputUnit.label})</Label>
              <Input
                type="number"
                min={0}
                step="any"
                placeholder={`more than ${capped.limit / inputUnit.perCanonical}`}
                {...form.register("requestedLimit", {
                  setValueAs: (v) => (v === "" || v == null ? null : Number(v)),
                })}
              />
              <p className="text-muted-foreground text-[12px]">
                Current limit: {formatInInputUnit(capped.limit, capped.unit)}
              </p>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label>Details</Label>
            <Textarea
              rows={4}
              placeholder="What are you building, and why do you need more?"
              {...form.register("note")}
            />
            {noteError ? (
              <p className="text-destructive text-[12px]">
                {noteError.message}
              </p>
            ) : null}
          </div>
          <FormError message={form.formState.errors.root?.message} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={request.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={request.isPending}>
              {request.isPending ? "Sending..." : "Send request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
