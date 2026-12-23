import { describe, expect, test } from "bun:test";
import { SLEEP_INFO_NAME, synthesizeSleepInfo } from "./sleep-info";

describe("SleepInfo synthesis", () => {
  test("off yields no SleepInfo (prune path)", () => {
    expect(synthesizeSleepInfo("ns-dev", "off")).toBeNull();
  });

  test("nights sleeps every day (weekdays *)", () => {
    const si = synthesizeSleepInfo("ns-dev", "nights");
    expect(si).not.toBeNull();
    if (!si) return;
    expect(si.apiVersion).toBe("kube-green.com/v1alpha1");
    expect(si.kind).toBe("SleepInfo");
    expect(si.metadata.name).toBe(SLEEP_INFO_NAME);
    expect(si.metadata.namespace).toBe("ns-dev");
    expect(si.spec.weekdays).toBe("*");
    expect(si.spec.sleepAt).toBe("20:00");
    expect(si.spec.wakeUpAt).toBe("08:00");
    expect(si.spec.timeZone).toBe("UTC");
    expect(si.spec.suspendDeployments).toBe(true);
  });

  test("nights-weekends restricts wake triggers to weekdays (1-5)", () => {
    const si = synthesizeSleepInfo("ns-stg", "nights-weekends");
    expect(si).not.toBeNull();
    if (!si) return;
    // weekdays "1-5" means no wake trigger fires Sat/Sun, so the namespace
    // stays asleep from Friday 20:00 through Monday 08:00.
    expect(si.spec.weekdays).toBe("1-5");
    expect(si.spec.sleepAt).toBe("20:00");
    expect(si.spec.wakeUpAt).toBe("08:00");
  });

  test("stable object name across schedules (SSA the same object)", () => {
    const a = synthesizeSleepInfo("ns", "nights");
    const b = synthesizeSleepInfo("ns", "nights-weekends");
    expect(a?.metadata.name).toBe(b?.metadata.name);
  });
});
