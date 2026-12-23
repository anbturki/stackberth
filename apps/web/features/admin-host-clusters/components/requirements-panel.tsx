"use client";

import { ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import { useState } from "react";

const PROVIDERS = ["aws", "hetzner", "other"] as const;
type Provider = (typeof PROVIDERS)[number];

const NETWORK: Record<Provider, string[]> = {
  aws: [
    "Self-referencing SG rule (all TCP/UDP between cluster nodes)",
    "Outbound 443 to get.k3s.io, quay.io, tailscale.com",
  ],
  hetzner: [
    "Cloud firewall: all TCP/UDP between cluster nodes",
    "Outbound 443 to get.k3s.io, quay.io, tailscale.com",
  ],
  other: [
    "All TCP/UDP between cluster nodes (or at minimum: TCP 6443/10250/4240, UDP 8472)",
    "Outbound 443 to get.k3s.io, quay.io, tailscale.com",
  ],
};

const BOX = [
  "Ubuntu 22.04+ (kernel ≥ 5.10 for Cilium eBPF)",
  "2 vCPU / 2 GB RAM minimum (4 GB+ for prod)",
  "Sudo on the operator's SSH user",
];

export function RequirementsPanel({
  provider,
  flat,
}: {
  provider: string;
  flat?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const p: Provider = PROVIDERS.includes(provider as Provider)
    ? (provider as Provider)
    : "other";
  if (flat) {
    return (
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <Group title={`Network (${p})`} items={NETWORK[p]} />
        <Group title="Box" items={BOX} />
      </div>
    );
  }
  return (
    <section className="bg-card rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="hover:bg-secondary/40 flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2.5">
          <ClipboardCheck className="text-muted-foreground size-4" />
          <span className="text-[13.5px] font-medium">Requirements</span>
        </div>
        {open ? (
          <ChevronDown className="text-muted-foreground size-4" />
        ) : (
          <ChevronRight className="text-muted-foreground size-4" />
        )}
      </button>
      {open && (
        <div className="border-border/60 grid grid-cols-1 gap-x-6 gap-y-3 border-t px-4 py-3 sm:grid-cols-2">
          <Group title={`Network (${p})`} items={NETWORK[p]} />
          <Group title="Box" items={BOX} />
        </div>
      )}
    </section>
  );
}

function Group({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="space-y-1.5">
      <div className="text-muted-foreground text-[10.5px] font-medium tracking-wide uppercase">
        {title}
      </div>
      <ul className="space-y-1">
        {items.map((line) => (
          <li
            key={line}
            className="text-foreground flex items-start gap-2 text-[12px] leading-snug"
          >
            <span className="text-muted-foreground mt-[5px] size-1 shrink-0 rounded-full bg-current" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
