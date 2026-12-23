import { isIP } from "node:net";
import { k8s } from "@aliturki/stackberth-core/clients";

const K3S_APISERVER_PORT = 6443;
const IPV6 = 6;

// The joining box runs `tailscale up --accept-dns=false` (join.sh), so MagicDNS
// is off and a tailnet-only .ts.net name resolves nowhere there - k3s-agent then
// blocks forever in "starting". The server's advertised node address is in the
// apiserver cert SANs (install.sh --tls-san), so it is dialable fleet-wide and
// cert-valid with no DNS in the path.
//
// kubelet self-reports status.addresses and the apiserver only rejects
// duplicates, so the value is untrusted input: it ends up in a root systemd
// EnvironmentFile on the worker, where an embedded quote or newline would
// inject environment variables. Only a parseable IP literal is ever returned.
export function resolveAgentJoinAddress(
  nodes: k8s.V1Node[],
  serverHostname: string,
): string | null {
  const server =
    nodes.find((n) => n.metadata?.name === serverHostname) ??
    nodes.find((n) => k8s.isControlPlaneNode(n));
  if (!server) return null;

  const addresses = k8s.nodeInternalIps(server);
  // IPv4 first: bringup pins node-ip to `tailscale ip -4`, and a dual-stack node
  // would otherwise hand back an address the rest of the fleet may not route.
  const ip =
    addresses.find((a) => isIP(a) === 4) ??
    addresses.find((a) => isIP(a) === 6);
  if (!ip) return null;

  const host = isIP(ip) === IPV6 ? `[${ip}]` : ip;
  return `https://${host}:${K3S_APISERVER_PORT}`;
}
