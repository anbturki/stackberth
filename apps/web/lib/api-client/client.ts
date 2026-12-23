import { treaty } from "@elysiajs/eden";
import type { App } from "@stackberth/api";
import { config } from "@/lib/config";

// Browser: call same-origin so the web pod's catch-all Route Handler
// (app/api/[...path]/route.ts) proxies to API_URL server-side. This keeps
// the image hostname-agnostic - the CI build deliberately omits
// NEXT_PUBLIC_API_URL.
// SSR: config.api.url is server-side API_URL (container:port).
// Dev fallback: localhost:3601 when neither is set.
const baseUrl =
  config.api.url ||
  (typeof window !== "undefined"
    ? window.location.origin
    : "http://localhost:3601");

export const api = treaty<App>(baseUrl, {
  fetch: {
    credentials: "include",
  },
});
