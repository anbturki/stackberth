// Org-scoped usage measurement. `readings` resolves every registered meter
// source once and merges their quantities per kind (kinds with no source stay
// absent -> surfaced as "unmetered" at view assembly; a meter never fabricates a
// value). `byApp` breaks the workspace's compute usage down per app. Limits,
// status, and the reset window come from the entitlement layer; this service
// only measures.

import {
  METER_KIND,
  METER_KIND_UNITS,
  type MeterKind,
} from "@aliturki/stackberth-common/constants";
import type { OrgId, UsageByApp } from "@aliturki/stackberth-common/schemas";
import {
  projectsRepository,
  type ServiceAllocationInterval,
  usageRepository,
} from "@aliturki/stackberth-db";
import type { UsageWindowBounds } from "../lib/usage-window";
import { type MeterContext, type MeterReading, meterSources } from "./meter";
import { sumReservedUsage } from "./meter/synthesized";

export type MeterReadings = Partial<Record<MeterKind, MeterReading>>;

const PCT = 100;

function groupByProject(
  intervals: readonly ServiceAllocationInterval[],
): Map<string, ServiceAllocationInterval[]> {
  const byProject = new Map<string, ServiceAllocationInterval[]>();
  for (const it of intervals) {
    const list = byProject.get(it.projectId) ?? [];
    list.push(it);
    byProject.set(it.projectId, list);
  }
  return byProject;
}

export const usageService = {
  async readings(
    orgId: OrgId,
    window: UsageWindowBounds,
    asOf: Date,
  ): Promise<MeterReadings> {
    const ctx: MeterContext = { orgId, window, asOf };
    const parts = await Promise.all(
      meterSources().map((source) => source.resolve(ctx)),
    );
    return Object.assign({}, ...parts) as MeterReadings;
  },

  // Per-app share of the workspace's compute usage for the window (to date, via
  // asOf). An app is a project (hidden 1:1 container surfaced as an app); usage
  // under a removed project is dropped, so the shown shares sum to 100. Sorted
  // highest first.
  async byApp(
    orgId: OrgId,
    window: UsageWindowBounds,
    asOf: Date,
  ): Promise<UsageByApp[]> {
    const intervals = await usageRepository.allocationIntervals(orgId, window);
    if (intervals.length === 0) return [];
    const projects = await projectsRepository.list(orgId);
    const meta = new Map(projects.map((p) => [p.id, p]));

    const perApp: UsageByApp[] = [];
    for (const [projectId, group] of groupByProject(intervals)) {
      const project = meta.get(projectId);
      if (!project) continue;
      perApp.push({
        appId: projectId,
        appName: project.displayName,
        appSlug: project.slug,
        kind: METER_KIND.compute,
        unit: METER_KIND_UNITS[METER_KIND.compute],
        used: sumReservedUsage(group, window, asOf).computeVcpuHours,
        pct: 0,
      });
    }
    const total = perApp.reduce((sum, a) => sum + a.used, 0);
    for (const a of perApp) {
      a.pct = total > 0 ? Math.round((a.used / total) * PCT) : 0;
    }
    return perApp.sort((a, b) => b.used - a.used);
  },
};
