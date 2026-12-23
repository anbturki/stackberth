import { Building, ChevronRight } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { ColorSwatch } from "@/features/admin-tenants/components/color-swatch";
import { TenantAvatar } from "@/features/admin-tenants/components/tenant-avatar";
import { TenantStatusPill } from "@/features/admin-tenants/components/tenant-status-pill";
import { type ListAdminTenants, listAdminTenants } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";
import { NewTenantButton } from "./new-tenant-button";

export default async function AdminTenantsPage() {
  const reqHeaders = await headers();
  const { data, error } = await listAdminTenants({ headers: reqHeaders });
  const tenants = Array.isArray(data) ? data : [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={Building}
        title="Tenants"
        description="Every tenant on the platform."
        actions={<NewTenantButton />}
      />
      <AdminTenantsBody error={error} tenants={tenants} />
    </div>
  );
}

type Tenant = NonNullable<ListAdminTenants>[number];

function AdminTenantsBody({
  error,
  tenants,
}: {
  error: { status: number | string; value: unknown } | null;
  tenants: Tenant[];
}) {
  if (error) {
    return (
      <p className="text-destructive text-sm">
        failed to load tenants: {extractApiError(error)}
      </p>
    );
  }
  if (tenants.length === 0) {
    return (
      <EmptyState
        icon={Building}
        title="No tenants"
        description="Tenants will appear here once created."
      />
    );
  }
  return (
    <div className="bg-card overflow-hidden rounded-lg border">
      {tenants.map((t) => (
        <Link
          key={t.id}
          href={`/admin/tenants/${t.id}`}
          className="hover:bg-secondary/60 border-border/60 group flex items-center gap-3 border-b px-3.5 py-2.5 transition-colors last:border-b-0"
        >
          <TenantAvatar logoUrl={t.logoUrl} displayName={t.displayName} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <span className="truncate">{t.displayName}</span>
              <span className="text-muted-foreground font-mono text-[11px]">
                {t.slug}
              </span>
              {t.whiteLabel && (
                <span className="text-muted-foreground bg-secondary border-border inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px]">
                  white-label
                </span>
              )}
              <ColorSwatch color={t.primaryColor ?? null} />
              <ColorSwatch color={t.secondaryColor ?? null} />
            </div>
            <p className="text-muted-foreground mt-0.5 truncate text-[11.5px]">
              <span className="font-mono">
                {t.url.replace(/^https?:\/\//, "")}
              </span>
              {" - created "}
              {formatRelativeTime(t.createdAt)}
            </p>
          </div>
          <TenantStatusPill tenantId={t.id} compact />
          <ChevronRight className="text-muted-foreground/60 group-hover:text-foreground h-3.5 w-3.5 transition-colors" />
        </Link>
      ))}
    </div>
  );
}
