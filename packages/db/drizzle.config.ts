import { defineConfig } from "drizzle-kit";

// All schema concerns live under src/schema/ as separate files. drizzle-kit
// scans the directory, generating one consolidated migration per change.
export default defineConfig({
  schema: "./src/schema",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
