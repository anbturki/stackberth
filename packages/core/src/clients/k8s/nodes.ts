import type { V1Node } from "@kubernetes/client-node";
import type { K8sClient } from "./client";

const INTERNAL_IP = "InternalIP";
const EXTERNAL_IP = "ExternalIP";

export async function listNodes(client: K8sClient): Promise<V1Node[]> {
  const res = await client.core.listNode();
  return res.items;
}

// What K3s advertises as the node's --node-ip; bringup pins it to the tailnet
// address, the one every node in the fleet can dial (install.sh
// stage_k3s_install). Dual-stack nodes report one per family and kubelet
// self-reports the string, so a caller building a URL must pick a family and
// validate before trusting it.
export function nodeInternalIps(node: V1Node): string[] {
  const out: string[] = [];
  for (const addr of node.status?.addresses ?? []) {
    if (addr.type === INTERNAL_IP && addr.address) out.push(addr.address);
  }
  return out;
}

// Populated from --node-external-ip; empty until the node advertises one.
export function nodeExternalIp(node: V1Node): string | null {
  for (const addr of node.status?.addresses ?? []) {
    if (addr.type === EXTERNAL_IP && addr.address) return addr.address;
  }
  return null;
}

export function isControlPlaneNode(node: V1Node): boolean {
  const labels = node.metadata?.labels ?? {};
  return (
    "node-role.kubernetes.io/control-plane" in labels ||
    "node-role.kubernetes.io/master" in labels
  );
}

export async function getNode(
  client: K8sClient,
  name: string,
): Promise<V1Node> {
  return client.core.readNode({ name });
}

// Background propagation: don't wait on pod eviction. Stuck nodes have a dead
// kubelet anyway, so graceful drain is a no-op; forcing Background keeps the
// API call snappy.
export async function deleteNode(
  client: K8sClient,
  name: string,
): Promise<void> {
  await client.core.deleteNode({ name, propagationPolicy: "Background" });
}
