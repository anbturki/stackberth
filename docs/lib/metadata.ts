import type { Metadata } from "next";
import { appName, siteUrl } from "./shared";

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

type PageMetadata = {
  title: string;
  description?: string;
  path: string;
  image: { path: string; alt: string };
  type: "website" | "article";
};

/** Next replaces `openGraph` and `twitter` whole, so every page sets all of both. */
export function pageMetadata({
  title,
  description,
  path,
  image,
  type,
}: PageMetadata): Metadata {
  const url = siteUrl(path);
  const images = [
    { url: siteUrl(image.path), alt: image.alt, ...SHARE_IMAGE_SIZE },
  ];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type,
      images,
      siteName: appName,
      locale: "en_US",
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
