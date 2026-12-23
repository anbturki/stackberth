export type SearchParams = Record<string, string | string[] | undefined>;

const HOME_PATH = "/";
const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";
const PLACEHOLDER_ORIGIN = "http://localhost";

// Repeated names stay repeated: the signature on an OAuth query covers them all.
export function toQueryString(searchParams: SearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value = []] of Object.entries(searchParams)) {
    for (const item of [value].flat()) query.append(key, item);
  }
  return query.toString();
}

// Where to go after sign-in. An app asking for access arrives here with its
// OAuth query, which must be replayed; other pages pass a same-origin `next`.
export function continueTo(searchParams: SearchParams): string {
  if (typeof searchParams.client_id === "string") {
    return `${AUTHORIZE_PATH}?${toQueryString(searchParams)}`;
  }
  const { next } = searchParams;
  if (typeof next !== "string" || !next.startsWith("/")) return HOME_PATH;
  if (!URL.canParse(next, PLACEHOLDER_ORIGIN)) return HOME_PATH;
  const target = new URL(next, PLACEHOLDER_ORIGIN);
  if (target.origin !== PLACEHOLDER_ORIGIN) return HOME_PATH;
  // A path that starts with two slashes is read by browsers as another site.
  const path = target.pathname.replace(/^\/+/, "/");
  return `${path}${target.search}`;
}
