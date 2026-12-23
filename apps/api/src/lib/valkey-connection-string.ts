export type ComposeValkeyUrlInput = {
  password: string;
  // The hostname tenants will dial. Inside the vCluster's default
  // namespace this is the bare ExternalName Service shortname.
  host: string;
  port?: number;
};

export const DEFAULT_VALKEY_PORT = 6379;

export function composeValkeyUrl(input: ComposeValkeyUrlInput): string {
  if (!input.password) {
    throw new Error("composeValkeyUrl requires a non-empty password");
  }
  // Valkey speaks the Redis wire protocol; clients use the redis:// scheme.
  const url = new URL(`redis://${input.host}`);
  url.password = encodeURIComponent(input.password);
  url.port = String(input.port ?? DEFAULT_VALKEY_PORT);
  return url.toString();
}
