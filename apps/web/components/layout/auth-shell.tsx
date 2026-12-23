import type { ReactNode } from "react";
import { PoweredByFooter } from "@/components/layout/poweredby-footer";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { BrandMark } from "@/components/tenant/brand-mark";
import { TenantBrandProvider } from "@/components/tenant/tenant-brand-provider";
import { TenantBrandStyle } from "@/components/tenant/tenant-brand-style";
import { getTenantBrand } from "@/lib/tenant";

export async function AuthShell({ children }: { children: ReactNode }) {
  const brand = await getTenantBrand();

  return (
    <TenantBrandProvider value={brand}>
      <TenantBrandStyle brand={brand} />
      <div className="bg-background flex h-full flex-col">
        <header className="flex h-[50px] shrink-0 items-center justify-between border-b px-5">
          <BrandMark size="md" />
          <ThemeToggle />
        </header>
        <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
          <div className="w-full max-w-[380px]">{children}</div>
        </main>
        <PoweredByFooter />
      </div>
    </TenantBrandProvider>
  );
}
