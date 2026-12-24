import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/shared";

export const dynamic = "force-static";

/** Search and user-fetch agents of the AI assistants, named so the policy is visible. */
const AI_CRAWLERS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "MistralAI-Index",
  "MistralAI-User",
  "Meta-WebIndexer",
  "Meta-ExternalFetcher",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: AI_CRAWLERS, allow: "/" },
    ],
    sitemap: siteUrl("/sitemap.xml"),
  };
}
