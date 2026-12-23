// Offline smoke for the Cloudflare custom-hostnames client used by the tenant
// custom-domain + app edge-cert paths. Pins the exact CF API method/path/body
// each function emits - in particular the `?hostname=` filter that drives
// listCustomHostnamesByName, whose result removeAppEdgeCert deletes (a filter
// regression there would be destructive). Live TLS issuance is NOT covered.
// Pure, no env gate.

import type {
  CloudflareClient,
  CustomHostname,
} from "@aliturki/stackberth-core/clients";
import { cloudflare } from "@aliturki/stackberth-core/clients";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

type RecordedCall = { method: string; path: string; body?: unknown };

function recorder(result: unknown): {
  client: CloudflareClient;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const client: CloudflareClient = {
    async request<T>(
      path: string,
      init?: { method?: string; body?: unknown },
    ): Promise<T> {
      calls.push({ method: init?.method ?? "GET", path, body: init?.body });
      return result as T;
    },
  };
  return { client, calls };
}

const ZONE = "zone-abc-123";
const HOST = "app.tenant.example.com";

async function main() {
  console.log("[1] createCustomHostname -> POST with ssl http/dv ...");
  {
    const { client, calls } = recorder({ id: "ch1", hostname: HOST });
    await cloudflare.createCustomHostname(client, ZONE, HOST);
    assert(calls[0].method === "POST", `want POST, got ${calls[0].method}`);
    assert(
      calls[0].path === `/zones/${ZONE}/custom_hostnames`,
      `bad path: ${calls[0].path}`,
    );
    const body = calls[0].body as {
      hostname: string;
      ssl: { method: string; type: string };
    };
    assert(body.hostname === HOST, "hostname must be passed");
    assert(
      body.ssl.method === "txt",
      `ssl.method must be the txt default, got ${body.ssl.method}`,
    );
    assert(body.ssl.type === "dv", `ssl.type must be dv, got ${body.ssl.type}`);
  }

  console.log(
    "[2] listCustomHostnamesByName -> GET ?hostname= (url-encoded) ...",
  );
  {
    const rows: CustomHostname[] = [
      { id: "ch1", hostname: HOST, status: "active" },
    ];
    const { client, calls } = recorder(rows);
    const got = await cloudflare.listCustomHostnamesByName(client, ZONE, HOST);
    assert(calls[0].method === "GET", "list is GET");
    assert(
      calls[0].path ===
        `/zones/${ZONE}/custom_hostnames?hostname=${encodeURIComponent(HOST)}`,
      `filter must be a flat ?hostname= query, got: ${calls[0].path}`,
    );
    assert(got.length === 1 && got[0].id === "ch1", "returns the matched rows");
  }

  console.log("[3] listCustomHostnamesByName encodes metacharacters ...");
  {
    const { client, calls } = recorder([]);
    await cloudflare.listCustomHostnamesByName(client, ZONE, "a b&c=d");
    assert(
      calls[0].path.endsWith(`?hostname=${encodeURIComponent("a b&c=d")}`),
      `hostname must be url-encoded, got: ${calls[0].path}`,
    );
    assert(
      !calls[0].path.includes(" ") && !calls[0].path.includes("&c="),
      `raw metacharacters must not leak into the query: ${calls[0].path}`,
    );
  }

  console.log("[4] deleteCustomHostname -> DELETE .../{id} ...");
  {
    const { client, calls } = recorder({ id: "ch1" });
    await cloudflare.deleteCustomHostname(client, ZONE, "ch1");
    assert(calls[0].method === "DELETE", "delete is DELETE");
    assert(
      calls[0].path === `/zones/${ZONE}/custom_hostnames/ch1`,
      `bad delete path: ${calls[0].path}`,
    );
  }

  console.log("");
  console.log("OK - custom-hostname-client smoke");
}

main();
