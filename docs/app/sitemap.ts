import type { MetadataRoute } from "next";
import { lastChange } from "@/lib/last-change";
import { siteUrl } from "@/lib/shared";
import { source } from "@/lib/source";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: siteUrl("/"),
      lastModified: lastChange("app/(home)", "components/home"),
    },
    ...source.getPages().map((page) => ({
      url: siteUrl(page.url),
      lastModified: lastChange(`content/docs/${page.path}`),
    })),
  ];
}
