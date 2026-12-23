"use client";

import { PLATFORM_TENANT_ID } from "@aliturki/stackberth-common/constants";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DeleteTenantDialog,
  TenantEditDialog,
  useSyncAdminTenantDomain,
} from "@/features/admin-tenants";
import type { GetAdminTenant } from "@/lib/api-client";

export function TenantActions({
  tenant,
}: {
  tenant: NonNullable<GetAdminTenant>;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const sync = useSyncAdminTenantDomain();
  const isPlatformTenant = tenant.id === PLATFORM_TENANT_ID;
  const canSync = !isPlatformTenant && !!tenant.customDomain;

  async function handleSync() {
    try {
      const result = await sync.mutateAsync(tenant.id);
      if (result.status === "disabled") {
        toast.info("custom domain sync disabled (CF env not configured)");
      } else if (result.status === "removed") {
        toast.success("custom hostname removed at CF");
      } else if (result.status === "registered") {
        toast.success(`custom hostname registered (${result.cfStatus})`);
      } else {
        toast.success("no change");
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "domain sync failed");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
        <Pencil className="h-3.5 w-3.5" />
        Edit
      </Button>
      {canSync ? (
        <Button
          variant="outline"
          size="sm"
          onClick={handleSync}
          disabled={sync.isPending}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {sync.isPending ? "Syncing..." : "Re-verify domain"}
        </Button>
      ) : null}
      {!isPlatformTenant ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDeleting(true)}
          className="text-destructive hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      ) : null}
      <TenantEditDialog
        open={editing}
        onOpenChange={setEditing}
        tenant={tenant}
        onSuccess={() => router.refresh()}
      />
      {!isPlatformTenant ? (
        <DeleteTenantDialog
          open={deleting}
          onOpenChange={setDeleting}
          tenantId={tenant.id}
          tenantSlug={tenant.slug}
          onDeleted={() => router.push("/admin/tenants")}
        />
      ) : null}
    </div>
  );
}
