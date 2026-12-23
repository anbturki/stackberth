import { describe, expect, test } from "bun:test";
import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import {
  type DurableJob,
  durableJobKey,
  endpointReadinessPayloadSchema,
} from "./jobs";

describe("endpointReadinessPayloadSchema", () => {
  test("accepts a public service with a url", () => {
    const parsed = endpointReadinessPayloadSchema.parse({
      buildJobId: "bj_1",
      url: "https://app.example.com",
      isPublic: true,
    });

    expect(parsed.url).toBe("https://app.example.com");
  });

  test("accepts a null url, which is how a private service is expressed", () => {
    const parsed = endpointReadinessPayloadSchema.parse({
      buildJobId: "bj_1",
      url: null,
      isPublic: false,
    });

    expect(parsed.url).toBeNull();
  });

  test("rejects an empty buildJobId, which would orphan the step write", () => {
    const result = endpointReadinessPayloadSchema.safeParse({
      buildJobId: "",
      url: null,
      isPublic: false,
    });

    expect(result.success).toBe(false);
  });

  test("rejects a url that is not a url", () => {
    const result = endpointReadinessPayloadSchema.safeParse({
      buildJobId: "bj_1",
      url: "app.example.com",
      isPublic: true,
    });

    expect(result.success).toBe(false);
  });

  test("rejects a missing isPublic rather than defaulting it", () => {
    const result = endpointReadinessPayloadSchema.safeParse({
      buildJobId: "bj_1",
      url: null,
    });

    expect(result.success).toBe(false);
  });
});

describe("durableJobKey", () => {
  const job = (buildJobId: string): DurableJob => ({
    kind: DURABLE_JOB_KIND["endpoint-readiness"],
    payload: { buildJobId, url: null, isPublic: false },
  });

  test("is stable for the same build, so a resend dedupes", () => {
    expect(durableJobKey(job("bj_1"))).toBe(durableJobKey(job("bj_1")));
  });

  test("differs across builds, so concurrent deploys both run", () => {
    expect(durableJobKey(job("bj_1"))).not.toBe(durableJobKey(job("bj_2")));
  });

  test("is within the engine's 256 character id bound", () => {
    expect(durableJobKey(job("bj_1")).length).toBeLessThanOrEqual(256);
  });
});

describe("durableJobKey for cluster-bootstrap-watch", () => {
  const watchJob = (attemptId: string): DurableJob => ({
    kind: DURABLE_JOB_KIND["cluster-bootstrap-watch"],
    payload: { hostClusterId: "hc_1", attemptId },
  });

  test("keys on attemptId, so a re-run of install.sh starts a fresh watch", () => {
    expect(durableJobKey(watchJob("tok_1"))).not.toBe(
      durableJobKey(watchJob("tok_2")),
    );
  });

  test("is stable for the same attempt", () => {
    expect(durableJobKey(watchJob("tok_1"))).toBe(
      durableJobKey(watchJob("tok_1")),
    );
  });
});
