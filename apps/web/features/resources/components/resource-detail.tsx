import {
  MANAGED_SERVICE_KIND,
  MANAGED_SERVICE_STATUS,
  type ManagedService,
  type ManagedServiceStatus,
  type ObjectStoreSpec,
  type PostgresSpec,
  type RedisSpec,
} from "@aliturki/stackberth-common/schemas";
import { Loader2 } from "lucide-react";
import { type DotTone, StatusDot } from "@/components/common/status-dot";
import { CompactPageHeader } from "@/components/compact-page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";
import { NETWORK_SCOPE_LABEL } from "../labels";
import { DeleteResourceButton } from "./delete-resource-button";
import { InjectionEditorCard } from "./injection-editor-card";
import { NetworkAccessCard } from "./network-access-card";
import { ObjectStorageCredentialsCard } from "./object-storage-credentials-card";
import { PostgresCredentialsCard } from "./postgres-credentials-card";
import { ProvisioningPoller } from "./provisioning-poller";
import { RenameResourceTitle } from "./rename-resource-title";
import { ValkeyCredentialsCard } from "./valkey-credentials-card";

export function ResourceDetailView({
  resource,
  back,
}: {
  resource: ManagedService;
  back: { href: string; label: string };
}) {
  const meta = RESOURCE_KIND_META[resource.kind];
  const Icon = meta.icon;
  const cells = metaCells(resource);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <CompactPageHeader
        back={back}
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-4 shrink-0" />
            <RenameResourceTitle id={resource.id} name={resource.displayName} />
            <StatusDot tone={tone(resource.status)} />
          </span>
        }
        meta={[
          <span key="slug" className="font-mono text-[11.5px]">
            {resource.slug}
          </span>,
          <span key="kind" className="text-[11.5px]">
            {meta.label}
          </span>,
        ]}
        trailing={
          <>
            <StatusPill status={resource.status} />
            <DeleteResourceButton resource={resource} redirectTo={back.href} />
          </>
        }
      />

      <ProvisioningPoller status={resource.status} />

      {isProvisioning(resource.status) && (
        <div className="bg-muted text-muted-foreground flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-[12px]">
          <Loader2 className="size-3.5 animate-spin" />
          Provisioning. This can take a minute; status updates automatically.
        </div>
      )}

      {resource.statusMessage && (
        <div className="bg-[var(--err-bg)] border-[var(--err)]/30 text-[var(--err)] rounded-lg border px-3.5 py-2.5 font-mono text-[11.5px]">
          {resource.statusMessage}
        </div>
      )}

      <MetaGrid cells={cells} />

      {resource.kind === MANAGED_SERVICE_KIND.POSTGRES &&
        resource.status === MANAGED_SERVICE_STATUS.HEALTHY && (
          <PostgresCredentialsCard resource={resource} />
        )}

      {resource.kind === MANAGED_SERVICE_KIND.REDIS &&
        resource.status === MANAGED_SERVICE_STATUS.HEALTHY && (
          <ValkeyCredentialsCard resource={resource} />
        )}

      {resource.kind === MANAGED_SERVICE_KIND.OBJECT_STORE &&
        resource.status === MANAGED_SERVICE_STATUS.HEALTHY && (
          <ObjectStorageCredentialsCard resource={resource} />
        )}

      {resource.kind === MANAGED_SERVICE_KIND.POSTGRES && (
        <NetworkAccessCard resource={resource} />
      )}

      <InjectionEditorCard resource={resource} />
    </div>
  );
}

type Cell = { label: string; value: React.ReactNode };

function metaCells(resource: ManagedService): Cell[] {
  const base: Cell[] = [
    { label: "Kind", value: RESOURCE_KIND_META[resource.kind].label },
    { label: "Created", value: formatDateTime(resource.createdAt) },
  ];
  if (resource.kind === MANAGED_SERVICE_KIND.POSTGRES) {
    const spec = resource.spec as PostgresSpec;
    return [
      { label: "Version", value: `Postgres ${spec.postgresVersion}` },
      { label: "Storage", value: spec.storageSize },
      { label: "Instances", value: spec.instances },
      { label: "Scope", value: NETWORK_SCOPE_LABEL[resource.networkScope] },
      ...base,
    ];
  }
  if (resource.kind === MANAGED_SERVICE_KIND.REDIS) {
    const spec = resource.spec as RedisSpec;
    return [
      { label: "Engine", value: `Valkey ${spec.valkeyVersion}` },
      { label: "Storage", value: spec.storageSize },
      {
        label: "Snapshot schedule",
        value: (
          <span className="font-mono text-[11.5px]">{spec.backupSchedule}</span>
        ),
      },
      { label: "Retention", value: spec.backupRetention },
      ...base,
    ];
  }
  const spec = resource.spec as ObjectStoreSpec;
  return [
    {
      label: "Bucket",
      value: (
        <span className="font-mono text-[12px]">
          {spec.bucketName ?? "pending"}
        </span>
      ),
    },
    { label: "Region", value: spec.region ?? "auto" },
    {
      label: "Endpoint",
      value: (
        <span className="break-all font-mono text-[11px]">
          {spec.endpoint ?? "pending"}
        </span>
      ),
    },
    {
      label: "Account",
      value: spec.cloudflareCredentialId ? "Tenant CF account" : "Platform",
    },
    ...base,
  ];
}

function MetaGrid({ cells }: { cells: Cell[] }) {
  return (
    <Card className="overflow-hidden p-0">
      <CardContent className="bg-border grid grid-cols-2 gap-px p-0 md:grid-cols-4">
        {cells.map((c) => (
          <div
            key={c.label}
            className="bg-card flex flex-col gap-1 px-3.5 py-3"
          >
            <p className="text-muted-foreground text-[10px] uppercase tracking-wider">
              {c.label}
            </p>
            <p className="text-[13px] font-[550]">{c.value}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function tone(status: ManagedServiceStatus): DotTone {
  if (status === MANAGED_SERVICE_STATUS.HEALTHY) return "ok";
  if (status === MANAGED_SERVICE_STATUS.FAILED) return "err";
  return "warn";
}

function isProvisioning(status: ManagedServiceStatus): boolean {
  return (
    status === MANAGED_SERVICE_STATUS.PENDING ||
    status === MANAGED_SERVICE_STATUS.SYNCING
  );
}

function StatusPill({ status }: { status: ManagedServiceStatus }) {
  if (status === MANAGED_SERVICE_STATUS.HEALTHY) {
    return (
      <Badge variant="outline" className="text-[10px]">
        healthy
      </Badge>
    );
  }
  if (status === MANAGED_SERVICE_STATUS.FAILED) {
    return (
      <Badge variant="destructive" className="text-[10px]">
        failed
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[10px]">
      {status}
    </Badge>
  );
}
