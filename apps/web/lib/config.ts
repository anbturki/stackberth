// Web app config. Server side hits the api directly (container -> container
// inside docker-compose, e.g. http://api:3601). The browser uses same-origin
// + Next.js's /api/[...path] proxy so the api works through any host the
// web is exposed on (localhost, CF Tunnel, custom domain) without rebaking
// NEXT_PUBLIC_API_URL.
const apiUrl =
  typeof window === "undefined"
    ? (process.env.API_URL ?? "http://localhost:3601")
    : window.location.origin;

export const config = {
  api: {
    url: apiUrl,
  },
};
