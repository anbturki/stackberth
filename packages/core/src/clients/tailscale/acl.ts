import type { TailscalePolicyFile, TailscaleRequestContext } from "./types";

export type AclModule = {
  get(): Promise<TailscalePolicyFile>;
  set(
    content: string,
    opts?: { ifMatch?: string },
  ): Promise<TailscalePolicyFile>;
};

// Tailscale validates the ACL syntax + runs the embedded tests block at save
// time and rejects with 400 on any failure. ifMatch from a prior get() avoids
// clobbering concurrent edits; pass "ts-default" to match only the
// auto-generated default ACL.
export function aclModule(ctx: TailscaleRequestContext): AclModule {
  const path = `/tailnet/${ctx.tailnet}/acl`;
  return {
    async get() {
      const res = await ctx.request(path, {
        method: "GET",
        accept: "application/hujson",
      });
      return { etag: res.headers.get("etag") ?? "", content: res.text };
    },
    async set(content, opts = {}) {
      const headers: Record<string, string> = {};
      if (opts.ifMatch) headers["If-Match"] = opts.ifMatch;
      const res = await ctx.request(path, {
        method: "POST",
        body: content,
        accept: "application/hujson",
        contentType: "application/hujson",
        headers,
      });
      return { etag: res.headers.get("etag") ?? "", content: res.text };
    },
  };
}
