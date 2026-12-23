import type { McpScope } from "@aliturki/stackberth-common/constants";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { assertCapability, McpCapabilityError } from "../../capability";
import type { McpContext } from "../../context";
import { fail, ok } from "./output";

// Thrown by a tool to surface a client-safe, actionable message (not-found,
// not-a-member, conflict) that runGuarded passes through instead of masking.
export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpToolError";
  }
}

// Every tool body runs through this: enforce the required scope (null = ungated),
// wrap the result in ok(), and mask any unexpected error as a generic fail().
export async function runGuarded(
  ctx: McpContext,
  scope: McpScope | null,
  produce: () => Promise<unknown> | unknown,
): Promise<CallToolResult> {
  try {
    if (scope) assertCapability(ctx, scope);
    return ok(await produce());
  } catch (err) {
    if (err instanceof McpCapabilityError || err instanceof McpToolError) {
      return fail(err.message);
    }
    return fail("The operation could not be completed.", err);
  }
}
