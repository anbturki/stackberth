import type { ClusterTier } from "@aliturki/stackberth-common/schemas";
import { Server } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/common/status-badge";
import { TierBadge } from "@/components/common/tier-badge";
import { DetailField } from "@/components/page/detail-field";
import { PageHeader } from "@/components/page/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getAdminCluster } from "@/lib/api-client";
import { ResourceOverrideEditor } from "./resource-override-editor";

export default async function AdminClusterDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const reqHeaders = await headers();
  const { id } = await params;
  const response = await getAdminCluster(id, { headers: reqHeaders });
  if (response.error) notFound();
  const data = response.data;
  if (!data || !("id" in data)) notFound();

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader
        icon={Server}
        title={<span className="font-mono">{data.slug}</span>}
        description={data.displayName}
      />
      <Card>
        <CardContent className="grid grid-cols-2 gap-4 pt-6 text-sm">
          <DetailField label="Status">
            <StatusBadge status={data.status} />
          </DetailField>
          <DetailField label="Tier">
            <TierBadge tier={data.tier as ClusterTier} />
          </DetailField>
          <DetailField label="Org id">
            <code className="font-mono text-xs">{data.organizationId}</code>
          </DetailField>
          <DetailField label="Host namespace">
            <code className="font-mono text-xs">{data.hostNamespace}</code>
          </DetailField>
        </CardContent>
      </Card>
      <ResourceOverrideEditor
        clusterId={data.id}
        initial={data.resourceOverrides ?? null}
      />
    </div>
  );
}
