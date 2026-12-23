import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output bundles the runtime + traced node_modules into
  // .next/standalone so the prod image only needs that + .next/static +
  // public to run. See apps/web/Dockerfile.
  output: "standalone",
  // Public hostname of a tunnel to the dev server, if you use one.
  allowedDevOrigins: process.env.DEV_ORIGIN ? [process.env.DEV_ORIGIN] : [],
  async headers() {
    // public/install.sh + public/join.sh are served by Next's static
    // handler. Default headers set max-age=0 but no nosniff and no
    // no-store; override so CF + browsers never serve a stale post-patch
    // copy and never MIME-sniff text/x-shellscript into something else.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "x-frame-options", value: "DENY" },
          {
            key: "content-security-policy",
            value: "frame-ancestors 'none'",
          },
          { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/:script(install\\.sh|join\\.sh)",
        headers: [
          { key: "cache-control", value: "no-store" },
          { key: "x-content-type-options", value: "nosniff" },
          {
            key: "content-type",
            value: "text/x-shellscript; charset=utf-8",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
