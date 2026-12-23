// Catch-all proxy to the api server. The api is cluster-internal only (not
// exposed on the tailnet), so the browser hits the web's tailnet hostname for
// everything and Next.js proxies /api/* to API_URL server-side. See
// lib/proxy-to-api.ts for why this is a Route Handler, not a next.config rewrite.
//
// More specific Route Handlers (e.g. app/api/health/route.ts) win over this
// catch-all per Next.js routing precedence.

import { forwardToApi } from "@/lib/proxy-to-api";

export const GET = forwardToApi;
export const POST = forwardToApi;
export const PUT = forwardToApi;
export const PATCH = forwardToApi;
export const DELETE = forwardToApi;
export const OPTIONS = forwardToApi;
export const HEAD = forwardToApi;
