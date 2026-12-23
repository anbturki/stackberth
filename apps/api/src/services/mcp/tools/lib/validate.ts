import type { ZodType } from "zod";
import { McpToolError } from "./guard";

// Re-validate through a refined schema (cross-field rules the SDK's raw-shape
// advertisement can't carry), surfacing a client-safe message on failure.
export function parseInput<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
      .join("; ");
    throw new McpToolError(`Invalid input: ${detail}`);
  }
  return result.data;
}
