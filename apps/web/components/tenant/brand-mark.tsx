"use client";

import { PLATFORM_BRAND_NAME } from "@aliturki/stackberth-common/constants";
import { useState } from "react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { useTenantBrand } from "@/components/tenant/tenant-brand-provider";

export function BrandMark({ size = "sm" }: { size?: "sm" | "md" }) {
  const brand = useTenantBrand();
  const logoUrl = brand?.logoUrl ?? null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const name = brand?.displayName ?? PLATFORM_BRAND_NAME;
  const showTenantLogo = !!logoUrl && failedUrl !== logoUrl;

  // Tenant white-label with an uploaded logo: their badge + name.
  if (showTenantLogo) {
    const imgBadgeClass =
      size === "md"
        ? "size-7 text-[15px] rounded-md"
        : "size-6 text-[13px] rounded";
    return (
      <div className="flex items-center gap-2">
        <div
          className={`bg-primary text-primary-foreground grid shrink-0 place-items-center font-mono font-semibold leading-none shadow-sm ${imgBadgeClass}`}
        >
          <img
            src={logoUrl ?? ""}
            alt={name}
            onError={() => setFailedUrl(logoUrl)}
            className="size-full rounded object-cover"
          />
        </div>
        <span className="text-[13px] font-[640] tracking-tight">{name}</span>
      </div>
    );
  }

  // Platform brand: the Stackberth "Layers" lockup (mark + wordmark).
  if (name === PLATFORM_BRAND_NAME) {
    return <Logo size={size} />;
  }

  // Tenant white-label without a logo: the mark + their name.
  return (
    <div className="flex items-center gap-2">
      <LogoMark size={size === "md" ? 28 : 20} className="shrink-0" />
      <span className="text-[13px] font-[640] tracking-tight">{name}</span>
    </div>
  );
}
