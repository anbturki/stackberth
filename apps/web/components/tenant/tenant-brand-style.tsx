import type { TenantBrand } from "@aliturki/stackberth-common/schemas";
import { hexToAccent } from "@aliturki/stackberth-common/utils/color";

export function TenantBrandStyle({ brand }: { brand: TenantBrand | null }) {
  if (!brand?.primaryColor) return null;
  const accent = hexToAccent(brand.primaryColor);
  if (!accent) return null;
  const css = `:root{--accent-h:${accent.hue};--accent-c:${accent.chroma};}`;
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: css values originate from validated hex schema
    <style dangerouslySetInnerHTML={{ __html: css }} />
  );
}
