import { describe, expect, it } from "bun:test";
import type { k8s } from "@aliturki/stackberth-core/clients";
import {
  summarizeAddonWorkload,
  summarizeCilium,
  summarizeNodes,
} from "./host-cluster-health.summary";

const JUST_NOW = 10_000;
const PAST_WINDOW = 10 * 60_000;

function ago(ms: number): Date {
  return new Date(Date.now() - ms);
}

function node(name: string, ready: boolean, ageMs: number): k8s.V1Node {
  return {
    metadata: { name, creationTimestamp: ago(ageMs) },
    status: {
      conditions: [{ type: "Ready", status: ready ? "True" : "False" }],
    },
  };
}

function pod(name: string, ready: boolean, ageMs: number): k8s.V1Pod {
  return {
    metadata: { name, creationTimestamp: ago(ageMs) },
    status: {
      conditions: [{ type: "Ready", status: ready ? "True" : "False" }],
    },
  };
}

describe("summarizeNodes", () => {
  it("is ok when every node is Ready", () => {
    const check = summarizeNodes([
      node("server", true, PAST_WINDOW),
      node("agent", true, PAST_WINDOW),
    ]);
    expect(check.status).toBe("ok");
    expect(check.detail).toBe("2/2 Ready");
  });

  it("reports a freshly joined NotReady node as progressing, not fail", () => {
    const check = summarizeNodes([
      node("server", true, PAST_WINDOW),
      node("agent", false, JUST_NOW),
    ]);
    expect(check.status).toBe("progressing");
    expect(check.detail).toBe("1/2 Ready (agent joining)");
  });

  it("fails once a NotReady node is older than the join window", () => {
    const check = summarizeNodes([
      node("server", true, PAST_WINDOW),
      node("agent", false, PAST_WINDOW),
    ]);
    expect(check.status).toBe("fail");
    expect(check.detail).toBe("1/2 Ready (agent NotReady)");
  });

  // The whole point of the progressing state is that it must never mask a real
  // fault: a broken old node alongside a joining one still reads as fail, and
  // only the broken one is named.
  it("fails and names only the stuck node when a joiner is also present", () => {
    const check = summarizeNodes([
      node("server", true, PAST_WINDOW),
      node("stuck", false, PAST_WINDOW),
      node("joining", false, JUST_NOW),
    ]);
    expect(check.status).toBe("fail");
    expect(check.detail).toBe("1/3 Ready (stuck NotReady)");
  });

  it("fails when no nodes are registered at all", () => {
    expect(summarizeNodes([]).status).toBe("fail");
  });
});

describe("summarizeCilium", () => {
  it("is ok when every agent pod is Ready", () => {
    const check = summarizeCilium(
      [pod("cilium-a", true, PAST_WINDOW), pod("cilium-b", true, JUST_NOW)],
      false,
    );
    expect(check.status).toBe("ok");
    expect(check.detail).toBe("2/2 pods Ready");
  });

  it("treats a just-scheduled agent pod as progressing", () => {
    const check = summarizeCilium(
      [pod("cilium-a", true, PAST_WINDOW), pod("cilium-b", false, JUST_NOW)],
      false,
    );
    expect(check.status).toBe("progressing");
    expect(check.detail).toBe("1/2 pods Ready (1 starting)");
  });

  it("fails when an agent pod has been not-Ready past the window", () => {
    const check = summarizeCilium(
      [pod("cilium-a", true, PAST_WINDOW), pod("cilium-b", false, PAST_WINDOW)],
      false,
    );
    expect(check.status).toBe("fail");
    expect(check.detail).toBe("1/2 pods Ready");
  });

  it("warns rather than fails when the pod list could not be read", () => {
    expect(summarizeCilium([], true).status).toBe("warn");
  });

  it("fails when the DaemonSet has no pods at all", () => {
    expect(summarizeCilium([], false).status).toBe("fail");
  });
});

function workloadPod(
  name: string,
  opts: {
    ready?: boolean;
    ageMs?: number;
    phase?: string;
    waitingReason?: string;
    restarts?: number;
  } = {},
): k8s.V1Pod {
  const { ready = true, ageMs = PAST_WINDOW, phase = "Running" } = opts;
  return {
    metadata: { name, creationTimestamp: ago(ageMs) },
    status: {
      phase,
      conditions: [{ type: "Ready", status: ready ? "True" : "False" }],
      containerStatuses: [
        {
          name: "app",
          image: "app:1",
          imageID: "",
          restartCount: opts.restarts ?? 0,
          ready,
          state: opts.waitingReason
            ? { waiting: { reason: opts.waitingReason } }
            : { running: {} },
        },
      ],
    },
  };
}

describe("summarizeAddonWorkload", () => {
  it("is ok when every non-terminal pod is Ready", () => {
    const check = summarizeAddonWorkload("cloudnative-pg", [
      workloadPod("cnpg-1"),
    ]);
    expect(check.status).toBe("ok");
    expect(check.detail).toBe("1/1 pods Ready");
  });

  it("names the check after the addon so the report is scannable", () => {
    expect(summarizeAddonWorkload("zot", [workloadPod("zot-1")]).name).toBe(
      "zot running",
    );
  });

  // The release label also selects Helm hook/test pods. cert-manager's
  // startupapicheck ends Succeeded and zot's test-connection ends Failed;
  // grading either as "never Ready" would fail a healthy addon.
  it("ignores terminal hook and test pods", () => {
    const check = summarizeAddonWorkload("cert-manager", [
      workloadPod("cert-manager-1"),
      workloadPod("startupapicheck", { ready: false, phase: "Succeeded" }),
      workloadPod("test-connection", { ready: false, phase: "Failed" }),
    ]);
    expect(check.status).toBe("ok");
    expect(check.detail).toBe("1/1 pods Ready");
  });

  it("fails when the release owns nothing but terminal pods", () => {
    const check = summarizeAddonWorkload("zot", [
      workloadPod("test-connection", { ready: false, phase: "Failed" }),
    ]);
    expect(check.status).toBe("fail");
    expect(check.detail).toBe("installed, but no running workload found");
  });

  it("fails when the release owns no pods at all", () => {
    const check = summarizeAddonWorkload("metrics-server", []);
    expect(check.status).toBe("fail");
  });

  it("reports a freshly rolled pod as progressing, not fail", () => {
    const check = summarizeAddonWorkload("cert-manager", [
      workloadPod("cert-manager-1"),
      workloadPod("cert-manager-2", { ready: false, ageMs: JUST_NOW }),
    ]);
    expect(check.status).toBe("progressing");
    expect(check.detail).toBe("1/2 pods Ready (1 starting)");
  });

  // The whole point of this check: a green addon row over a wedged workload.
  it("fails a crash-looping pod and surfaces the reason and restart count", () => {
    const check = summarizeAddonWorkload("metrics-server", [
      workloadPod("metrics-server-x", {
        ready: false,
        waitingReason: "CrashLoopBackOff",
        restarts: 58,
      }),
    ]);
    expect(check.status).toBe("fail");
    expect(check.detail).toBe(
      "0/1 pods Ready (metrics-server-x: CrashLoopBackOff x58)",
    );
  });

  it("does not let a starting pod mask a stuck one", () => {
    const check = summarizeAddonWorkload("cert-manager", [
      workloadPod("starting", { ready: false, ageMs: JUST_NOW }),
      workloadPod("wedged", {
        ready: false,
        waitingReason: "ImagePullBackOff",
      }),
    ]);
    expect(check.status).toBe("fail");
    expect(check.detail).toContain("wedged: ImagePullBackOff");
  });

  it("degrades to warn, not fail, when the pods could not be listed", () => {
    const check = summarizeAddonWorkload("zot", [], true);
    expect(check.status).toBe("warn");
    expect(check.detail).toBe("could not list its workloads");
  });
});
