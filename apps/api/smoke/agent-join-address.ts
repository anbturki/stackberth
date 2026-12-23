// Pure smoke for the address an agent is told to join against. The live path
// (console -> apiserver -> join.sh -> k3s-agent) needs a real cluster and is NOT
// covered here; what is covered is the policy that decides which node and which
// address, including the rejection of anything that is not an IP literal.
// kubelet self-reports status.addresses and the apiserver only rejects
// duplicates, so that value reaches a root systemd EnvironmentFile on the
// worker and must never carry shell or env-file syntax. Pure, no env gate.

import type { V1Node } from "@kubernetes/client-node";
import { resolveAgentJoinAddress } from "../src/lib/agent-join-address";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

const SERVER = "host-abc123";
const CONTROL_PLANE_LABELS = { "node-role.kubernetes.io/control-plane": "" };

function node(
  name: string,
  addresses: Array<{ type: string; address: string }>,
  controlPlane = false,
): V1Node {
  return {
    metadata: {
      name,
      labels: controlPlane ? CONTROL_PLANE_LABELS : {},
    },
    status: { addresses },
  };
}

function main() {
  console.log("[1] picks the node named like the cluster server ...");
  {
    const nodes = [
      node("worker-1", [{ type: "InternalIP", address: "100.1.1.1" }]),
      node(SERVER, [{ type: "InternalIP", address: "100.2.2.2" }], true),
    ];
    const url = resolveAgentJoinAddress(nodes, SERVER);
    assert(
      url === "https://100.2.2.2:6443",
      `wrong node picked: ${url}; a worker address would make every join fail`,
    );
  }

  console.log(
    "[2] falls back to the control-plane node on a name mismatch ...",
  );
  {
    const nodes = [
      node("worker-1", [{ type: "InternalIP", address: "100.1.1.1" }]),
      node(
        "renamed-server",
        [{ type: "InternalIP", address: "100.3.3.3" }],
        true,
      ),
    ];
    assert(
      resolveAgentJoinAddress(nodes, SERVER) === "https://100.3.3.3:6443",
      "control-plane fallback must apply when the node was renamed out-of-band",
    );
  }

  console.log("[3] ignores ExternalIP - only the advertised node-ip joins ...");
  {
    const nodes = [
      node(SERVER, [
        { type: "ExternalIP", address: "203.0.113.10" },
        { type: "InternalIP", address: "100.4.4.4" },
      ]),
    ];
    assert(
      resolveAgentJoinAddress(nodes, SERVER) === "https://100.4.4.4:6443",
      "ExternalIP is not in the apiserver cert SANs; joining it fails TLS",
    );
  }

  console.log("[4] prefers IPv4, brackets IPv6 when it is all there is ...");
  {
    const dual = [
      node(SERVER, [
        { type: "InternalIP", address: "fd7a:115c:a1e0::1" },
        { type: "InternalIP", address: "100.5.5.5" },
      ]),
    ];
    assert(
      resolveAgentJoinAddress(dual, SERVER) === "https://100.5.5.5:6443",
      "dual-stack must prefer the IPv4 the fleet routes",
    );
    const v6only = [
      node(SERVER, [{ type: "InternalIP", address: "fd7a:115c:a1e0::1" }]),
    ];
    const url = resolveAgentJoinAddress(v6only, SERVER);
    assert(
      url === "https://[fd7a:115c:a1e0::1]:6443",
      `IPv6 must be bracketed or the URL is unparseable, got ${url}`,
    );
    assert(URL.canParse(url ?? ""), "emitted URL must parse");
  }

  console.log("[5] rejects anything that is not an IP literal ...");
  {
    const hostile = [
      node(SERVER, [
        { type: "InternalIP", address: "1.2.3.4'\nLD_PRELOAD=/tmp/evil.so\n'" },
      ]),
    ];
    assert(
      resolveAgentJoinAddress(hostile, SERVER) === null,
      "an address carrying env-file syntax must never be handed to a worker",
    );
    const named = [
      node(SERVER, [{ type: "InternalIP", address: "host.tail1234.ts.net" }]),
    ];
    assert(
      resolveAgentJoinAddress(named, SERVER) === null,
      "a DNS name must be rejected: the joining box runs with MagicDNS off",
    );
  }

  console.log("[6] no server node, or no address, yields no URL ...");
  assert(resolveAgentJoinAddress([], SERVER) === null, "empty node list");
  assert(
    resolveAgentJoinAddress(
      [node("worker-1", [{ type: "InternalIP", address: "100.9.9.9" }])],
      SERVER,
    ) === null,
    "no server and no control-plane node must not fall back to a worker",
  );
  assert(
    resolveAgentJoinAddress([node(SERVER, [])], SERVER) === null,
    "a server node with no addresses yields null, not a malformed URL",
  );

  console.log("");
  console.log("OK - agent-join-address smoke (6/6 checks)");
}

main();
