import { describe, expect, test } from "bun:test";
import { DEPLOY_STATUS } from "@aliturki/stackberth-common/schemas";
import type { V1Deployment, V1DeploymentStatus } from "@kubernetes/client-node";
import {
  deriveDeployState,
  shouldAdvanceDeployStatus,
} from "./deployment-state";

function dep(replicas: number | undefined, status?: V1DeploymentStatus) {
  return { spec: { replicas } as V1Deployment["spec"], status } as V1Deployment;
}

describe("deriveDeployState", () => {
  test("no deployment yields SYNCING", () => {
    expect(deriveDeployState(undefined).status).toBe(DEPLOY_STATUS.SYNCING);
  });

  test("ReplicaFailure yields FAILED with a product message (no raw k8s text)", () => {
    const s = deriveDeployState(
      dep(1, {
        conditions: [
          {
            type: "ReplicaFailure",
            status: "True",
            message: 'pods "x-" is forbidden: exceeded quota',
          },
        ],
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.FAILED);
    expect(s.message).toBe("Reached the plan's resource limit.");
  });

  test("ReplicaFailure without a quota reason yields a generic product message", () => {
    const s = deriveDeployState(
      dep(1, {
        conditions: [{ type: "ReplicaFailure", status: "True" }],
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.FAILED);
    expect(s.message).toBe("Could not start instances.");
  });

  test("ProgressDeadlineExceeded yields FAILED", () => {
    const s = deriveDeployState(
      dep(1, {
        conditions: [
          {
            type: "Progressing",
            status: "False",
            reason: "ProgressDeadlineExceeded",
          },
        ],
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.FAILED);
  });

  test("desired zero replicas yields IDLE (scaled to zero / asleep)", () => {
    const s = deriveDeployState(
      dep(0, {
        conditions: [{ type: "Available", status: "True" }],
        replicas: 0,
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.IDLE);
    expect(s.message).toBeNull();
  });

  test("a genuine failure still wins over desired-zero", () => {
    const s = deriveDeployState(
      dep(0, {
        conditions: [{ type: "ReplicaFailure", status: "True" }],
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.FAILED);
  });

  test("Available with a ready replica yields HEALTHY", () => {
    const s = deriveDeployState(
      dep(1, {
        conditions: [{ type: "Available", status: "True" }],
        readyReplicas: 1,
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.HEALTHY);
  });

  test("desired one but no ready replica yet yields SYNCING (waking/deploying)", () => {
    const s = deriveDeployState(
      dep(1, {
        conditions: [{ type: "Available", status: "True" }],
        readyReplicas: 0,
      }),
    );
    expect(s.status).toBe(DEPLOY_STATUS.SYNCING);
  });
});

describe("shouldAdvanceDeployStatus", () => {
  test("settled HEALTHY flips to IDLE when scaled to zero", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.HEALTHY, DEPLOY_STATUS.IDLE),
    ).toBe(true);
  });

  test("settled HEALTHY is held against transient re-derivations", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.HEALTHY, DEPLOY_STATUS.SYNCING),
    ).toBe(false);
  });

  test("IDLE advances freely as the app wakes", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.IDLE, DEPLOY_STATUS.SYNCING),
    ).toBe(true);
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.IDLE, DEPLOY_STATUS.HEALTHY),
    ).toBe(true);
  });

  test("FAILED and SUPERSEDED are frozen forever", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.FAILED, DEPLOY_STATUS.HEALTHY),
    ).toBe(false);
    expect(
      shouldAdvanceDeployStatus(
        DEPLOY_STATUS.SUPERSEDED,
        DEPLOY_STATUS.HEALTHY,
      ),
    ).toBe(false);
  });

  test("in-flight statuses advance normally", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.SYNCING, DEPLOY_STATUS.HEALTHY),
    ).toBe(true);
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.PENDING, DEPLOY_STATUS.SYNCING),
    ).toBe(true);
  });

  test("no self-transition", () => {
    expect(
      shouldAdvanceDeployStatus(DEPLOY_STATUS.HEALTHY, DEPLOY_STATUS.HEALTHY),
    ).toBe(false);
  });
});
