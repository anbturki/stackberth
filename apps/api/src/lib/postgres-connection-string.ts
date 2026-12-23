// Build DATABASE_URL from already-decoded credentials. Pure URL composer;
// the caller (postgres handler) owns Secret decoding so we don't decode
// the same basic-auth Secret twice per request.

export type ComposeUrlInput = {
  username: string;
  password: string;
  host: string;
  databaseName: string;
  port?: number;
};

export const DEFAULT_PG_PORT = 5432;

export function composePostgresDatabaseUrl(input: ComposeUrlInput): string {
  if (!input.username || !input.password) {
    throw new Error(
      "composePostgresDatabaseUrl: username and password are required",
    );
  }
  const url = new URL(`postgresql://${input.host}`);
  url.username = encodeURIComponent(input.username);
  url.password = encodeURIComponent(input.password);
  url.port = String(input.port ?? DEFAULT_PG_PORT);
  url.pathname = `/${input.databaseName}`;
  url.searchParams.set("sslmode", "require");
  return url.toString();
}
