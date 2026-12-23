export type SearchParams = Record<string, string | string[] | undefined>;

const HOME_PATH = "/";
const AUTHORIZE_PATH = "/api/auth/mcp/authorize";
const PLACEHOLDER_ORIGIN = "http://localhost";

// Where to go after sign-in. An app asking for access arrives here with its
// OAuth query, which must be replayed; other pages pass a same-origin `next`.
export function continueTo(searchParams: SearchParams): string {
  if (typeof searchParams.client_id === "string") {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams)) {
      if (typeof value === "string") query.set(key, value);
    }
    return `${AUTHORIZE_PATH}?${query}`;
  }
  const { next } = searchParams;
  if (typeof next !== "string" || !next.startsWith("/")) return HOME_PATH;
  const target = new URL(next, PLACEHOLDER_ORIGIN);
  if (target.origin !== PLACEHOLDER_ORIGIN) return HOME_PATH;
  return `${target.pathname}${target.search}`;
}
