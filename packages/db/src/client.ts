// Drizzle Postgres client. Connection is lazy: getDb() reads DATABASE_URL on
// first call so module imports don't fail under tools that load the module
// without a real database (Better Auth CLI, drizzle-kit generate, etc.).
//
// The full schema is the merge of every src/schema/*.ts module. Better Auth's
// drizzle adapter inspects `db._.fullSchema` to look up `user` / `session` /
// etc. by name; if the merge is missing, requests fail with
// "model 'user' not found in the schema object."

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type FullSchema = typeof schema;
type Db = ReturnType<typeof drizzle<FullSchema>>;
type PostgresClient = ReturnType<typeof postgres>;

let cachedDb: Db | null = null;
let cachedClient: PostgresClient | null = null;

function getOrCreateClient(): PostgresClient {
  if (cachedClient) return cachedClient;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }
  cachedClient = postgres(url, { prepare: false });
  return cachedClient;
}

export function getDb(): Db {
  if (cachedDb) return cachedDb;
  cachedDb = drizzle(getOrCreateClient(), { schema });
  return cachedDb;
}

// Raw postgres-js client. Required for LISTEN/NOTIFY (drizzle
// doesn't expose .listen). Same connection pool as getDb() so we don't
// double-connect.
export function getPostgresClient(): PostgresClient {
  return getOrCreateClient();
}

// Close the pool and clear the cache so a short-lived process (a smoke, a
// one-off script) can exit naturally instead of hanging on the open connection
// + its reconnect timer. No-op when nothing has connected. The long-lived API
// server never calls this - its pool lives for the process lifetime.
export async function closeDb(): Promise<void> {
  if (!cachedClient) return;
  const client = cachedClient;
  cachedClient = null;
  cachedDb = null;
  await client.end({ timeout: 5 });
}
