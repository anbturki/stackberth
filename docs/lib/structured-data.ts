import { LICENCE_URL, REPOSITORY_URL } from "@/components/home/content";
import { HOME_DESCRIPTION, HOME_SHARE_IMAGE } from "./home";
import { appName, docsRoute, getPageImageUrl, siteUrl } from "./shared";

const CONTEXT = "https://schema.org";

const websiteId = () => `${siteUrl("/")}#website`;

export function homeJsonLd() {
  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "WebSite",
        "@id": websiteId(),
        name: appName,
        url: siteUrl("/"),
      },
      {
        "@type": "SoftwareApplication",
        name: appName,
        description: HOME_DESCRIPTION,
        url: siteUrl("/"),
        image: siteUrl(HOME_SHARE_IMAGE.path),
        applicationCategory: "DeveloperApplication",
        softwareVersion: "0.1",
        softwareRequirements:
          "Docker with Compose; Node.js 20.12 or later, or Bun",
        license: LICENCE_URL,
        sameAs: REPOSITORY_URL,
      },
    ],
  };
}

type DocsPageData = {
  url: string;
  slugs: string[];
  data: { title?: string; description?: string };
};

export function docsJsonLd(page: DocsPageData) {
  const { title, description } = page.data;
  const trail = [{ name: appName, path: "/" }];
  // Folders such as /docs/packages have no page, so they are not listed.
  if (page.url !== docsRoute) trail.push({ name: "Docs", path: docsRoute });
  trail.push({ name: title ?? appName, path: page.url });

  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: trail.map(({ name, path }, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name,
          item: siteUrl(path),
        })),
      },
      {
        "@type": "TechArticle",
        headline: title,
        description,
        url: siteUrl(page.url),
        image: siteUrl(getPageImageUrl(page).url),
        isPartOf: { "@type": "WebSite", "@id": websiteId(), name: appName },
      },
    ],
  };
}
