"use client";

import { PROJECT_URL } from "@aliturki/stackberth-common/constants";
import { LogoMark } from "@/components/brand/logo";
import { useTenantBrand } from "@/components/tenant/tenant-brand-provider";

export function PoweredByFooter() {
  const brand = useTenantBrand();
  if (!brand || brand.whiteLabel) return null;
  return (
    <footer className="text-muted-foreground flex shrink-0 items-center justify-center gap-1.5 px-6 py-4 text-[11px]">
      Powered by
      <a
        href={PROJECT_URL}
        target="_blank"
        rel="noreferrer"
        className="hover:text-foreground inline-flex items-center gap-1 underline-offset-2 hover:underline"
      >
        <LogoMark size={13} className="shrink-0" />
        Stackberth
      </a>
    </footer>
  );
}
