"use client";

import type {
  CleanupStepResult,
  HostClusterDeleteReport,
} from "@aliturki/stackberth-common/schemas";
import { updateHostClusterInputSchema } from "@aliturki/stackberth-common/schemas";
import {
  Check,
  Loader2,
  Minus,
  Pencil,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, type FieldError } from "react-hook-form";
import { toast } from "sonner";
import {
  deleteHostClusterAction,
  updateHostClusterAction,
} from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { FormSelect } from "@/components/forms/form-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAdminTenants } from "@/features/admin-tenants";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { CLEANUP_STEP_LABELS } from "../lib/cleanup";
import { REACH_MODE_OPTIONS, splitIps } from "../lib/reach";

// Past pending/failed, the server keeps the existing Tailscale tag (live
// OAuth client + machines own it) and only flips the DB tenantId pointer.
// Re-tagging Tailscale is a separate operator action.
const TAG_REDERIVE_STATES = new Set(["pending", "failed"]);

export function HostClusterActions({
  id,
  slug,
  displayName,
  tenantId,
  bootstrapState,
  reachMode,
  ingressPublicIps,
}: {
  id: string;
  slug: string;
  displayName: string;
  tenantId: string;
  bootstrapState: string;
  reachMode: string;
  ingressPublicIps: string[];
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-foreground gap-1.5"
        onClick={() => setEditOpen(true)}
      >
        <Pencil className="h-3.5 w-3.5" />
        Edit
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-destructive gap-1.5"
        onClick={() => setDeleteOpen(true)}
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete
      </Button>
      <EditDialog
        id={id}
        displayName={displayName}
        tenantId={tenantId}
        bootstrapState={bootstrapState}
        reachMode={reachMode}
        ingressPublicIps={ingressPublicIps}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteDialog
        id={id}
        slug={slug}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </div>
  );
}

function EditDialog({
  id,
  displayName,
  tenantId,
  bootstrapState,
  reachMode,
  ingressPublicIps,
  open,
  onOpenChange,
}: {
  id: string;
  displayName: string;
  tenantId: string;
  bootstrapState: string;
  reachMode: string;
  ingressPublicIps: string[];
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const tenants = useAdminTenants();
  const [pending, startTransition] = useTransition();
  const initial = {
    displayName,
    tenantId,
    reachMode: reachMode as "public-ip" | "tunnel",
    ingressPublicIps,
  };
  const form = useZodForm(updateHostClusterInputSchema, {
    defaultValues: initial,
  });
  const errors = form.formState.errors;
  const willRederiveTag = TAG_REDERIVE_STATES.has(bootstrapState);

  const handleOpenChange = (next: boolean) => {
    if (!next && pending) return;
    onOpenChange(next);
    if (next) form.reset(initial);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit host</DialogTitle>
          <DialogDescription>
            Display name, tenant, and public reach (mode + ingress IPs) are
            editable. Slug, provider, and region are baked into infrastructure
            and stay immutable.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => {
            startTransition(async () => {
              const res = await updateHostClusterAction(id, values);
              if (res.ok) {
                toast.success("host updated");
                onOpenChange(false);
              } else {
                form.setError("root", { message: res.message });
              }
            });
          })}
        >
          <FormField
            type="text"
            label="Display name"
            required
            error={errors.displayName}
            {...form.register("displayName")}
          />
          <div className="space-y-2">
            <Label htmlFor="tenantId">Tenant</Label>
            <Controller
              control={form.control}
              name="tenantId"
              render={({ field }) => (
                <Select
                  value={field.value ?? tenantId}
                  onValueChange={field.onChange}
                  disabled={tenants.isLoading}
                >
                  <SelectTrigger id="tenantId">
                    <SelectValue placeholder="Pick a tenant" />
                  </SelectTrigger>
                  <SelectContent>
                    {(tenants.data ?? []).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.displayName}{" "}
                        <span className="text-muted-foreground font-mono text-[11px]">
                          {t.slug}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <p className="text-muted-foreground text-[11.5px]">
              {willRederiveTag
                ? "No OAuth client yet; the Tailscale tag will be re-derived from the new tenant."
                : "Live OAuth client + machines own the existing Tailscale tag; only the DB ownership pointer flips. Re-tag with a separate re-install if you need it."}
            </p>
            {errors.tenantId && (
              <p className="text-destructive text-[11.5px]">
                {errors.tenantId.message}
              </p>
            )}
          </div>
          <Controller
            control={form.control}
            name="reachMode"
            render={({ field }) => (
              <FormSelect
                label="Reach mode"
                name="reachMode"
                value={field.value ?? reachMode}
                onValueChange={field.onChange}
                options={REACH_MODE_OPTIONS}
                error={errors.reachMode}
              />
            )}
          />
          <Controller
            control={form.control}
            name="ingressPublicIps"
            render={({ field }) => (
              <FormField
                type="text"
                label="Ingress public IP(s)"
                placeholder="203.0.113.10, 203.0.113.11"
                value={(field.value ?? []).join(", ")}
                onChange={(e) => field.onChange(splitIps(e.target.value))}
                error={errors.ingressPublicIps as FieldError | undefined}
              />
            )}
          />
          <FormError message={errors.root?.message} />
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CLEANUP_STEP_COUNT = Object.keys(CLEANUP_STEP_LABELS).length;

function DeleteDialog({
  id,
  slug,
  open,
  onOpenChange,
}: {
  id: string;
  slug: string;
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [report, setReport] = useState<HostClusterDeleteReport | null>(null);

  // Once the row is gone the page behind this dialog 404s, so EVERY dismissal
  // path after a successful delete has to leave - not just the Done button.
  // replace(), not push(): Back must not return to the dead host page either.
  const leave = () => {
    onOpenChange(false);
    router.replace("/admin/host-clusters");
  };

  const handleOpenChange = (next: boolean) => {
    if (pending) return;
    if (!next && report) {
      leave();
      return;
    }
    onOpenChange(next);
  };

  const runDelete = () =>
    startTransition(async () => {
      const res = await deleteHostClusterAction(id);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setReport(res.data);
      const failed = res.data.cleanup.filter((s) => s.status === "failed");
      if (failed.length) {
        toast.warning(
          `removed ${slug} with ${failed.length} cleanup warning(s)`,
        );
      } else {
        toast.success(`removed ${slug}`);
      }
    });

  const done = report !== null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {done ? `Deleted ${slug}` : `Delete ${slug}?`}
          </DialogTitle>
          <DialogDescription>
            Soft-deletes the host record and its node records, and best-effort
            cleans up the cluster's Tailscale devices, OAuth clients, tag
            policy, tunnel, and app DNS. The underlying machines and any K3s
            install on them are NOT touched: destroy the VMs yourself.
          </DialogDescription>
        </DialogHeader>

        {(pending || done) && (
          <CleanupChecklist steps={report?.cleanup ?? null} />
        )}

        <DialogFooter>
          {done ? (
            <Button type="button" onClick={leave}>
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={runDelete}
                disabled={pending}
              >
                {pending ? "Cleaning up..." : "Delete host"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CleanupChecklist({ steps }: { steps: CleanupStepResult[] | null }) {
  if (steps === null) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 text-[13px]">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Cleaning up {CLEANUP_STEP_COUNT} resources...
      </div>
    );
  }
  return (
    <ul className="space-y-1.5">
      {steps.map((s) => (
        <li key={s.key} className="flex items-center gap-2 text-[13px]">
          <StepIcon status={s.status} />
          <span className="text-foreground">{CLEANUP_STEP_LABELS[s.key]}</span>
          {s.detail && (
            <span className="text-muted-foreground text-[11.5px]">
              {s.detail}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function StepIcon({ status }: { status: CleanupStepResult["status"] }) {
  if (status === "failed") {
    return <TriangleAlert className="text-destructive h-3.5 w-3.5 shrink-0" />;
  }
  if (status === "skipped") {
    return <Minus className="text-muted-foreground h-3.5 w-3.5 shrink-0" />;
  }
  return <Check className="h-3.5 w-3.5 shrink-0 text-green-600" />;
}
