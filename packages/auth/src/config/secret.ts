export function readAuthSecret(): string {
  const raw = process.env.BETTER_AUTH_SECRET;
  if (raw && raw.length > 0) return raw;
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET is required in production");
  }
  return "dev-secret-change-me";
}

export const BASE_URL_FALLBACK =
  process.env.BETTER_AUTH_URL ?? "http://localhost:3601";
