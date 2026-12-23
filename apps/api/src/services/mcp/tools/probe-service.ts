import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { probeServiceEndpoint } from "../../service-probe.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerProbeService(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "probe_service",
    {
      title: "Probe service endpoint",
      description:
        "Actively probe a service's public endpoint from the control plane: an SSRF-guarded HEAD request to its URL (and health path when set), returning reachability, HTTP status, and latency. Only public services have an address; project/workspace-scoped services return exposed=false with no probes. Scoped to the active workspace.",
      inputSchema: { serviceId: z.string().min(1) },
    },
    ({ serviceId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        return probeServiceEndpoint(orgId, serviceId);
      }),
  );
}
