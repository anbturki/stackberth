import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export const PROBE_STATUSES = ["reachable", "unreachable"] as const;
export type ProbeStatus = (typeof PROBE_STATUSES)[number];

export type HttpProbe = {
  url: string;
  status: ProbeStatus;
  httpCode: number | null;
  latencyMs: number;
  error: string | null;
};

const PROBE_TIMEOUT_MS = 5_000;

// One SSRF-guarded reachability probe of a public URL: a HEAD request behind an
// abort timeout, preceded by a DNS-resolution check that refuses any target
// resolving to a private/loopback/link-local/multicast address. Shared by every
// caller (tenant + service probes) so the guard can never drift between them.
export async function probeHttp(url: string): Promise<HttpProbe> {
  const startedAt = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const blocked = await rejectIfInternalHost(url, ctrl.signal);
    if (blocked) return unreachable(url, startedAt, blocked);
    const resp = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: ctrl.signal,
    });
    return {
      url,
      status: "reachable",
      httpCode: resp.status,
      latencyMs: Date.now() - startedAt,
      error: null,
    };
  } catch (err) {
    return unreachable(
      url,
      startedAt,
      err instanceof Error ? err.message : String(err),
    );
  } finally {
    clearTimeout(timer);
  }
}

function unreachable(url: string, startedAt: number, error: string): HttpProbe {
  return {
    url,
    status: "unreachable",
    httpCode: null,
    latencyMs: Date.now() - startedAt,
    error,
  };
}

// SSRF guard. Hostnames/IP literals reaching here are user-influenced (custom
// domains, and in public-ip reach mode a wildcard A record points at a node
// ExternalIP that could be a private/tailnet address); reject when the host
// resolves to a non-public range. Known limitation: this is a TOCTOU pre-check,
// not interception - fetch() re-resolves and a hostile DNS server could rebind
// to a private IP. Mitigated by keeping probe callers gated (admin, or
// org-scoped to a resource the caller owns); the proper fix is socket-level
// interception which Bun doesn't expose today.
async function rejectIfInternalHost(
  rawUrl: string,
  signal: AbortSignal,
): Promise<string | null> {
  let host: string;
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    return "invalid url";
  }
  if (isIP(host)) {
    return isPrivateIp(host)
      ? `target resolves to non-public address ${host}`
      : null;
  }
  const addresses = await dnsLookup(host, {
    all: true,
    verbatim: true,
  }).catch((): Array<{ address: string }> => []);
  if (signal.aborted) return "dns lookup aborted";
  if (addresses.length === 0) return "dns lookup failed";
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      return `target resolves to non-public address ${address}`;
    }
  }
  return null;
}

function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) return isPrivateIpv6(ip);
  return isPrivateIpv4(ip);
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  // 100.64.0.0/10: carrier-grade NAT, the range Tailscale assigns every tailnet
  // node (and 100.100.100.100 MagicDNS). A node's ExternalIP/k8sServiceHost is
  // the tailnet IP in NAT'd/multi-node setups and operator surfaces are
  // tailnet-only, so this is the range the guard most needs to reject.
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  ) {
    return true;
  }
  if (lower.startsWith("ff")) return true;
  if (lower.startsWith("::ffff:")) {
    return isPrivateIpv4(lower.slice("::ffff:".length));
  }
  return false;
}
