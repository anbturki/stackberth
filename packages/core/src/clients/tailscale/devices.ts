import { TailscaleHttpError, type TailscaleRequestContext } from "./types";

export type TailscaleDevice = {
  // Stable per-tailnet device identifier; Tailscale docs call this the
  // "preferred" form, with the older numeric `id` kept for compatibility.
  // https://tailscale.com/api#tag/Devices
  id: string;
  hostname: string;
  // FQDN under MagicDNS, e.g. "acme-cluster-1.tail1234.ts.net".
  name: string;
  tags: string[];
  addresses: string[];
};

export type ListDevicesFilter = {
  // Match devices whose tags include this value. Accepts either the bare tag
  // ("platform-acme") or the prefixed form ("tag:platform-acme") - the
  // upstream API returns prefixed tags.
  tag?: string;
};

export type DevicesModule = {
  list(filter?: ListDevicesFilter): Promise<TailscaleDevice[]>;
  // Idempotent: a delete against an already-gone or not-in-tailnet device
  // is swallowed and reported as `{deleted:false}`. Tailscale's API does
  // not document a 404 on DELETE - the "missing" case shows up as 501
  // ("Device not owned by tailnet").
  delete(deviceId: string): Promise<{ deleted: boolean }>;
};

type RawDevice = {
  id?: string;
  nodeId?: string;
  hostname?: string;
  name?: string;
  tags?: string[];
  addresses?: string[];
};

const DELETE_IDEMPOTENT_STATUSES = new Set<number>([404, 501]);

function normalizeTagQuery(tag: string): string {
  return tag.startsWith("tag:") ? tag : `tag:${tag}`;
}

function asDevice(d: RawDevice): TailscaleDevice {
  return {
    id: d.nodeId ?? d.id ?? "",
    hostname: d.hostname ?? "",
    name: d.name ?? "",
    tags: d.tags ?? [],
    addresses: d.addresses ?? [],
  };
}

export function devicesModule(ctx: TailscaleRequestContext): DevicesModule {
  const tailnetCollection = `/tailnet/${ctx.tailnet}/devices`;
  return {
    async list(filter) {
      const res = await ctx.request(tailnetCollection, { method: "GET" });
      const parsed = JSON.parse(res.text) as { devices?: RawDevice[] };
      const raw = parsed.devices ?? [];
      const all = raw.map(asDevice);
      const withId = all.filter((d) => d.id);
      if (withId.length !== all.length) {
        console.warn("[tailscale] dropped devices missing id/nodeId", {
          dropped: all.length - withId.length,
        });
      }
      if (!filter?.tag) return withId;
      const want = normalizeTagQuery(filter.tag);
      return withId.filter((d) => d.tags.includes(want));
    },
    async delete(deviceId) {
      try {
        await ctx.request(`/device/${encodeURIComponent(deviceId)}`, {
          method: "DELETE",
        });
        return { deleted: true };
      } catch (err) {
        if (
          err instanceof TailscaleHttpError &&
          DELETE_IDEMPOTENT_STATUSES.has(err.status)
        ) {
          return { deleted: false };
        }
        throw err;
      }
    },
  };
}
