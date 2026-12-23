"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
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
import { useDeleteAdminTenant } from "../hooks/use-admin-tenants";

export function DeleteTenantDialog({
  open,
  onOpenChange,
  tenantId,
  tenantSlug,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  tenantId: string;
  tenantSlug: string;
  onDeleted?: () => void;
}) {
  const remove = useDeleteAdminTenant();
  const [confirmation, setConfirmation] = useState("");
  const canConfirm = confirmation === tenantSlug;

  useEffect(() => {
    if (!open) setConfirmation("");
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete tenant {tenantSlug}?</DialogTitle>
          <DialogDescription>
            This soft-deletes the tenant. Sign-in stops working on its subdomain
            and any custom domain immediately. Type the slug to confirm.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="confirm-slug">Type {tenantSlug} to confirm</Label>
          <Input
            id="confirm-slug"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            autoComplete="off"
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={remove.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canConfirm || remove.isPending}
            onClick={async () => {
              try {
                await remove.mutateAsync(tenantId);
                toast.success("tenant deleted");
                onOpenChange(false);
                onDeleted?.();
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "delete failed",
                );
              }
            }}
          >
            {remove.isPending ? "Deleting..." : "Delete tenant"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
