import { describe, expect, test } from "bun:test";
import {
  buildPollSchedule,
  describeProbe,
  ENDPOINT_READINESS_TIMING,
  isEndpointServing,
} from "./endpoint-readiness.policy";

const MAX_MS = 30_000;
const { timeoutMs, pollIntervalMs } = ENDPOINT_READINESS_TIMING;

const sum = (values: number[]): number =>
  values.reduce((total, value) => total + value, 0);

describe("isEndpointServing", () => {
  test("treats a 200 as serving", () => {
    expect(isEndpointServing(200)).toBe(true);
  });

  test("treats a redirect as serving", () => {
    expect(isEndpointServing(301)).toBe(true);
  });

  // A 404 comes from the app itself, so the edge and the app are both up.
  // Routing is the tenant's business, not a readiness failure.
  test("treats a 404 as serving", () => {
    expect(isEndpointServing(404)).toBe(true);
  });

  // A 500 is the app erroring, which still proves it is reachable. Only
  // gateway statuses mean the edge has not finished coming up.
  test("treats a 500 as serving", () => {
    expect(isEndpointServing(500)).toBe(true);
  });

  test.each([502, 503, 504])(
    "treats a %i gateway error as not serving",
    (s) => {
      expect(isEndpointServing(s)).toBe(false);
    },
  );

  test.each([520, 521, 522, 523, 524, 525, 526, 527, 530])(
    "treats the Cloudflare %i as not serving",
    (s) => {
      expect(isEndpointServing(s)).toBe(false);
    },
  );

  // A transport failure is reported as a null status, never a real code, so a
  // zero must not be mistaken for a served response.
  test("treats a zero status as not serving", () => {
    expect(isEndpointServing(0)).toBe(false);
  });
});

describe("describeProbe", () => {
  test("names the last response when the edge answered", () => {
    const note = describeProbe({ status: 522 });

    expect(note).toContain("522");
    expect(note).toContain("edge/certificate");
  });

  test("names the transport error when nothing answered", () => {
    const note = describeProbe({
      status: null,
      error: "getaddrinfo ENOTFOUND",
    });

    expect(note).toContain("DNS + TLS");
    expect(note).toContain("getaddrinfo ENOTFOUND");
  });
});

describe("buildPollSchedule", () => {
  const schedule = () => buildPollSchedule(timeoutMs, pollIntervalMs, MAX_MS);

  test("covers at least the full budget, so a run cannot give up early", () => {
    expect(sum(schedule())).toBeGreaterThanOrEqual(timeoutMs);
  });

  // The common case is an endpoint that is already live, so the first probe
  // must not sit behind a long backoff.
  test("starts at the fast interval", () => {
    expect(schedule()[0]).toBe(pollIntervalMs);
  });

  test("never waits longer than the cap", () => {
    for (const interval of schedule()) {
      expect(interval).toBeLessThanOrEqual(MAX_MS);
    }
  });

  test("doubles until it reaches the cap", () => {
    expect(schedule().slice(0, 4)).toEqual([4_000, 8_000, 16_000, 30_000]);
  });

  // The reason the backoff exists: each entry is one engine round-trip, and a
  // flat schedule would spend 120 of them on every deploy.
  test("costs far fewer steps than a flat schedule", () => {
    expect(schedule().length).toBeLessThan(timeoutMs / pollIntervalMs / 4);
  });

  // A durable handler must reach the same step ids on every replay pass.
  test("is deterministic across calls", () => {
    expect(schedule()).toEqual(schedule());
  });

  test("is empty when there is no budget", () => {
    expect(buildPollSchedule(0, pollIntervalMs, MAX_MS)).toEqual([]);
  });

  test("still probes once when the budget is under one interval", () => {
    expect(buildPollSchedule(1_000, pollIntervalMs, MAX_MS)).toEqual([
      pollIntervalMs,
    ]);
  });
});
