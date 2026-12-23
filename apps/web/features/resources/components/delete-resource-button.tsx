"use client";

import {
  MANAGED_SERVICE_KIND,
  type ManagedService,
  type ManagedServiceKind,
} from "@aliturki/stackberth-common/schemas";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { DeleteWithConfirmationDialog } from "@/components/forms/delete-with-confirmation-dialog";
import { Button } from "@/components/ui/button";
import { deleteManagedService } from "@/lib/api-client";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";

type Props = {
  resource: ManagedService;
  redirectTo: string;
};

export function DeleteResourceButton({ resource, redirectTo }: Props) {
  const router = useRouter();
  const meta = RESOURCE_KIND_META[resource.kind];
  const injected = meta.injectedKeys(resource.envVarKey);
  const attachedSummary = resource.attachToAllServices
    ? "all attached services"
    : `${resource.attachServiceIds.length} service(s)`;

  return (
    <DeleteWithConfirmationDialog
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
        >
          <Trash2 className="mr-1 h-4 w-4" />
          Delete
        </Button>
      }
      title={`Delete ${meta.label.toLowerCase()} "${resource.slug}"?`}
      description={
        <span className="block space-y-2">
          <span className="block">
            Will remove <span className="font-mono">{injected.join(", ")}</span>{" "}
            from {attachedSummary}.
          </span>
          <span className="block">
            Will destroy the underlying{" "}
            {underlyingArtifactDescription(resource.kind)}. Data is not
            recoverable.
          </span>
        </span>
      }
      confirmationText={resource.slug}
      confirmLabel={`Delete ${meta.label.toLowerCase()}`}
      successMessage="resource deleted"
      onConfirm={async () => {
        const { error } = await deleteManagedService(resource.id);
        if (error) throw error;
      }}
      onSuccess={() => {
        router.push(redirectTo);
      }}
    />
  );
}

function underlyingArtifactDescription(kind: ManagedServiceKind): string {
  if (kind === MANAGED_SERVICE_KIND.POSTGRES) return "database and its volume";
  if (kind === MANAGED_SERVICE_KIND.REDIS)
    return "Valkey instance, its volume, and snapshot schedule";
  return "storage bucket and its access credentials (bucket must be empty)";
}
