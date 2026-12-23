"use client";

import { createContext, useContext } from "react";
import { PLATFORM_BRAND_NAME } from "stackberth-common/constants";
import type { TenantBrand } from "stackberth-common/schemas";

const TenantBrandContext = createContext<TenantBrand | null>(null);

export function TenantBrandProvider({
  value,
  children,
}: {
  value: TenantBrand | null;
  children: React.ReactNode;
}) {
  return (
    <TenantBrandContext.Provider value={value}>
      {children}
    </TenantBrandContext.Provider>
  );
}

export function useTenantBrand(): TenantBrand | null {
  return useContext(TenantBrandContext);
}

// Display name to use in prose copy ("Connect GitHub to let X act on your
// repos"). Falls back to PLATFORM_BRAND_NAME when no tenant brand is in
// context (e.g. SSR before proxy injects headers, or outside the layout).
export function usePlatformName(): string {
  return useContext(TenantBrandContext)?.displayName ?? PLATFORM_BRAND_NAME;
}
