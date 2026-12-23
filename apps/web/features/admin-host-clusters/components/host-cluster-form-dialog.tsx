"use client";

import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HostClusterCreateForm } from "./host-cluster-create-form";

export function HostClusterFormDialog({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New host</DialogTitle>
          <DialogDescription>
            Creates a host record. Connect to Tailscale on the host detail page
            after creation - the OAuth client secret is issued then.
          </DialogDescription>
        </DialogHeader>
        <HostClusterCreateForm
          onCancel={() => onOpenChange(false)}
          onCreated={(host) => {
            onSuccess?.();
            onOpenChange(false);
            router.push(`/admin/host-clusters/${host.id}`);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
