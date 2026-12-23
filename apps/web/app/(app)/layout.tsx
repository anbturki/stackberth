import { PLATFORM_ADMIN_ROLE } from "@aliturki/stackberth-common/constants";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { CommandPalette } from "@/components/layout/command-palette";
import { PoweredByFooter } from "@/components/layout/poweredby-footer";
import { TenantBrandProvider } from "@/components/tenant/tenant-brand-provider";
import { TenantBrandStyle } from "@/components/tenant/tenant-brand-style";
import { getSessionWithOrg } from "@/lib/auth-client";
import { getTenantBrand } from "@/lib/tenant";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const reqHeaders = await headers();
  const { session } = await getSessionWithOrg(reqHeaders);
  if (!session) redirect("/sign-in");
  const isPlatformAdmin = session.user.role === PLATFORM_ADMIN_ROLE;
  const brand = await getTenantBrand();

  return (
    <TenantBrandProvider value={brand}>
      <TenantBrandStyle brand={brand} />
      <div className="flex h-full flex-col">
        {children}
        <PoweredByFooter />
      </div>
      <CommandPalette isPlatformAdmin={isPlatformAdmin} />
    </TenantBrandProvider>
  );
}
