import type { TenantBrand } from "@aliturki/stackberth-common/schemas";
import { headers } from "next/headers";
import { cache } from "react";
import { config } from "@/lib/config";

export type ResolvedTenant = {
  id: string;
  slug: string;
};

// Resolve the tenant brand by asking the API (server-to-server over HTTP).
// The web app is UI-only: it never imports backend packages (@aliturki/stackberth-core,
// @aliturki/stackberth-db) - tenant resolution, DB access, and SDKs all live behind the
// API. React's cache() dedupes this call within a single server render so
// layout + page + children share one lookup; the API caches per-host.
const resolveBrand = cache(async (): Promise<TenantBrand | null> => {
  const h = await headers();
  const host = h.get("host") ?? "";
  try {
    const res = await fetch(
      `${config.api.url}/api/tenants/brand?host=${encodeURIComponent(host)}`,
      { cache: "no-store" },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as TenantBrand | null;
    return body?.id ? body : null;
  } catch {
    return null;
  }
});

export async function getResolvedTenant(): Promise<ResolvedTenant | null> {
  const brand = await resolveBrand();
  return brand ? { id: brand.id, slug: brand.slug } : null;
}

export async function getTenantBrand(): Promise<TenantBrand | null> {
  return resolveBrand();
}
