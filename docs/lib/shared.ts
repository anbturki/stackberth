import { createGetUrl } from "fumadocs-core/source";

export const appName = "Stackberth";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";

export const gitConfig = {
  user: "anbturki",
  repo: "stackberth",
  branch: "main",
};

export const basePath = process.env.NEXT_PUBLIC_DOCS_BASE_PATH ?? "";

export const SITE_ORIGIN = "https://stackberth.aliturki.com";

/** Public address of a path, in the form the server answers with 200: no trailing slash. */
export function siteUrl(path: string) {
  return `${SITE_ORIGIN}${basePath}${path}`;
}

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, "image.png"];

  return { segments, url: getImageUrl(segments, page.locale) };
}
