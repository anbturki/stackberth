import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DetailField } from "@/components/page/detail-field";
import { PageHeader } from "@/components/page/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ColorSwatch } from "@/features/admin-tenants/components/color-swatch";
import { DomainLinkWithStatus } from "@/features/admin-tenants/components/domain-link-with-status";
import { TenantAvatar } from "@/features/admin-tenants/components/tenant-avatar";
import { TenantLogoField } from "@/features/admin-tenants/components/tenant-logo-field";
import { getAdminTenant } from "@/lib/api-client";
import { TenantActions } from "./tenant-actions";

export default async function AdminTenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const reqHeaders = await headers();
  const { id } = await params;
  const response = await getAdminTenant(id, { headers: reqHeaders });
  if (response.error) notFound();
  const data = response.data;
  if (!data || !("id" in data)) notFound();

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader
        avatar={
          <TenantAvatar
            logoUrl={data.logoUrl}
            displayName={data.displayName}
            size="lg"
          />
        }
        title={data.displayName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px]">{data.slug}</span>
            <DomainLinkWithStatus url={data.url} tenantId={data.id} />
          </span>
        }
        actions={<TenantActions tenant={data} />}
      />
      <Card>
        <CardContent className="grid grid-cols-2 gap-4 pt-6 text-sm">
          <DetailField label="Tenant id">
            <code className="font-mono text-xs">{data.id}</code>
          </DetailField>
          <DetailField label="White-label">
            <span className="text-[12px]">
              {data.whiteLabel ? "enabled" : "disabled"}
            </span>
          </DetailField>
          <DetailField label="Subdomain">
            <DomainLinkWithStatus
              url={data.subdomainUrl}
              tenantId={data.id}
              kind="subdomain"
            />
          </DetailField>
          <DetailField label="Custom domain">
            {data.customDomainUrl ? (
              <DomainLinkWithStatus
                url={data.customDomainUrl}
                tenantId={data.id}
                kind="customDomain"
              />
            ) : (
              <span className="text-muted-foreground text-[12px] italic">
                none
              </span>
            )}
          </DetailField>
          <DetailField label="Host cluster id">
            <code className="font-mono text-xs">
              {data.hostClusterId ?? "(platform default)"}
            </code>
          </DetailField>
          <DetailField label="Primary color">
            <ColorSwatch color={data.primaryColor ?? null} size="md" showHex />
          </DetailField>
          <DetailField label="Secondary color">
            <ColorSwatch
              color={data.secondaryColor ?? null}
              size="md"
              showHex
            />
          </DetailField>
          <DetailField label="Logo">
            <TenantLogoField
              logoUrl={data.logoUrl}
              displayName={data.displayName}
            />
          </DetailField>
        </CardContent>
      </Card>
    </div>
  );
}
