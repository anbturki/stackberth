// Smoke for the Tailscale devices module: tag-filter semantics + delete
// idempotency. The API schema has no `online` field, and an already-gone
// delete returns 501 "Device not owned by tailnet" rather than 404. This locks
// both invariants + the tag substring-collision guard so a regression on either
// is caught pre-push.

import { clients } from "@aliturki/stackberth-core";

const { TailscaleHttpError, devicesModule } = clients.tailscale;

type Ctx = Parameters<typeof devicesModule>[0];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

type RecordedCall = { path: string; method: string };

type Response =
  | { kind: "ok"; status: number; text: string }
  | { kind: "err"; status: number; body: string };

function makeCtx(responses: Response[]): { ctx: Ctx; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  let i = 0;
  return {
    calls,
    ctx: {
      tailnet: "example.ts.net",
      async request(path, init) {
        calls.push({ path, method: init?.method ?? "GET" });
        const r = responses[i++];
        if (!r) throw new Error(`unexpected request: ${path}`);
        if (r.kind === "ok") {
          return { status: r.status, headers: new Headers(), text: r.text };
        }
        throw new TailscaleHttpError(
          r.status,
          init?.method ?? "GET",
          path,
          r.body,
        );
      },
    },
  };
}

async function main() {
  console.log("[1] list() returns all devices when no filter ...");
  {
    const payload = {
      devices: [
        {
          nodeId: "n-A",
          id: "1",
          hostname: "a",
          name: "a.ts.net",
          tags: ["tag:foo"],
          addresses: ["100.0.0.1"],
        },
        {
          nodeId: "n-B",
          id: "2",
          hostname: "b",
          name: "b.ts.net",
          tags: ["tag:bar"],
          addresses: ["100.0.0.2"],
        },
      ],
    };
    const { ctx } = makeCtx([
      { kind: "ok", status: 200, text: JSON.stringify(payload) },
    ]);
    const mod = devicesModule(ctx);
    const all = await mod.list();
    assert(all.length === 2, `expected 2 devices, got ${all.length}`);
    assert(all[0].id === "n-A", "prefers nodeId over legacy id");
  }

  console.log("[2] list({tag:'foo'}) does NOT match tag:'foobar' ...");
  {
    const payload = {
      devices: [
        {
          nodeId: "n-A",
          hostname: "a",
          name: "a.ts.net",
          tags: ["tag:foo"],
          addresses: [],
        },
        {
          nodeId: "n-B",
          hostname: "b",
          name: "b.ts.net",
          tags: ["tag:foobar"],
          addresses: [],
        },
        {
          nodeId: "n-C",
          hostname: "c",
          name: "c.ts.net",
          tags: ["tag:other"],
          addresses: [],
        },
      ],
    };
    const { ctx } = makeCtx([
      { kind: "ok", status: 200, text: JSON.stringify(payload) },
    ]);
    const filtered = await devicesModule(ctx).list({ tag: "foo" });
    assert(
      filtered.length === 1,
      `expected exactly 1 device matching tag:foo (not tag:foobar); got ${filtered.length}`,
    );
    assert(filtered[0].id === "n-A", `expected n-A; got ${filtered[0].id}`);
  }

  console.log("[3] list({tag:'tag:foo'}) accepts already-prefixed tag ...");
  {
    const payload = {
      devices: [
        {
          nodeId: "n-A",
          hostname: "a",
          name: "a.ts.net",
          tags: ["tag:foo"],
          addresses: [],
        },
      ],
    };
    const { ctx } = makeCtx([
      { kind: "ok", status: 200, text: JSON.stringify(payload) },
    ]);
    const filtered = await devicesModule(ctx).list({ tag: "tag:foo" });
    assert(filtered.length === 1, "prefixed-tag filter must work");
  }

  console.log("[4] list() drops devices missing id AND nodeId ...");
  {
    const payload = {
      devices: [
        {
          nodeId: "n-A",
          hostname: "a",
          name: "a.ts.net",
          tags: [],
          addresses: [],
        },
        { hostname: "orphan", name: "orphan.ts.net", tags: [], addresses: [] },
      ],
    };
    const { ctx } = makeCtx([
      { kind: "ok", status: 200, text: JSON.stringify(payload) },
    ]);
    const all = await devicesModule(ctx).list();
    assert(
      all.length === 1,
      `orphan device without id must be dropped; got ${all.length}`,
    );
  }

  console.log("[5] delete() 200 -> {deleted: true} ...");
  {
    const { ctx, calls } = makeCtx([{ kind: "ok", status: 200, text: "" }]);
    const result = await devicesModule(ctx).delete("nodeid-xyz");
    assert(result.deleted === true, "204/200 path returns deleted:true");
    assert(calls[0].method === "DELETE", "must use DELETE method");
    assert(
      calls[0].path === "/device/nodeid-xyz",
      `unexpected path: ${calls[0].path}`,
    );
  }

  console.log("[6] delete() 404 -> {deleted: false} (idempotent) ...");
  {
    const { ctx } = makeCtx([{ kind: "err", status: 404, body: "not found" }]);
    const result = await devicesModule(ctx).delete("nodeid-gone");
    assert(result.deleted === false, "404 must be swallowed");
  }

  console.log(
    "[7] delete() 501 'Device not owned by tailnet' -> {deleted: false} ...",
  );
  {
    const { ctx } = makeCtx([
      { kind: "err", status: 501, body: "Device not owned by tailnet" },
    ]);
    const result = await devicesModule(ctx).delete("nodeid-orphan");
    assert(
      result.deleted === false,
      "501 (Tailscale's actual already-gone status) must be swallowed",
    );
  }

  console.log("[8] delete() 500 propagates ...");
  {
    const { ctx } = makeCtx([{ kind: "err", status: 500, body: "boom" }]);
    try {
      await devicesModule(ctx).delete("nodeid-x");
      throw new Error("expected throw");
    } catch (err) {
      assert(
        err instanceof TailscaleHttpError,
        "non-idempotent statuses must propagate as TailscaleHttpError",
      );
      assert(
        (err as InstanceType<typeof TailscaleHttpError>).status === 500,
        "status must be preserved",
      );
    }
  }

  console.log("[9] delete() URL-encodes the device id ...");
  {
    const { ctx, calls } = makeCtx([{ kind: "ok", status: 200, text: "" }]);
    await devicesModule(ctx).delete("node/with/slash");
    assert(
      calls[0].path === "/device/node%2Fwith%2Fslash",
      `expected encoded slash; got ${calls[0].path}`,
    );
  }

  console.log(
    "[10] list() never sends a query string for tag filter (client-side filter) ...",
  );
  {
    const payload = { devices: [] };
    const { ctx, calls } = makeCtx([
      { kind: "ok", status: 200, text: JSON.stringify(payload) },
    ]);
    await devicesModule(ctx).list({ tag: "foo" });
    assert(
      !calls[0].path.includes("?"),
      "list() must NOT push tag filter to server (Tailscale list API ignores it)",
    );
  }

  console.log("");
  console.log("OK - tailscale devices module smoke (10/10 checks)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
