"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GetAdminTenant } from "@/lib/api-client";
import { TenantEditForm } from "./tenant-edit-form";

export function TenantEditDialog({
  open,
  onOpenChange,
  tenant,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  tenant: NonNullable<GetAdminTenant>;
  onSuccess?: () => void;
}) {
  const close = () => {
    onOpenChange(false);
    onSuccess?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit tenant</DialogTitle>
          <DialogDescription>
            Slug is immutable; cached host -&gt; tenant lookups depend on it.
          </DialogDescription>
        </DialogHeader>
        <TenantEditForm tenant={tenant} onDone={close} />
      </DialogContent>
    </Dialog>
  );
}
