import { z } from "zod";
import {
  METER_KIND_UNITS,
  METER_KINDS,
  METER_NEAR_LIMIT_PCT,
  METER_STATUS,
  type MeterKind,
  type MeterStatus,
  type MeterUnit,
} from "../constants";
import type { ClusterTier } from "./cluster";
import type { GrantSet } from "./entitlement";
import type { SpendCapView } from "./spend-cap";

// Tenant-facing read views for the Usage page + get_usage MCP tool. These are
// server-produced output shapes (not user input), so - like WorkspaceLimits in
// namespace-plan.ts - they are plain types, not zod schemas. Product vocabulary
// only: no cluster/namespace/pod/quota noun crosses to end users or agents.

// The time span a usage rollup covers. `resetsAt` is when the current window
// rolls over (for example "window resets Aug 1") - the grant's reset
// boundary surfaced for display. ISO-8601 strings: Date does not survive JSON
// on the way to the browser or an MCP client.
export type UsageWindow = {
  start: string;
  end: string;
  resetsAt: string;
};

// One meter's standing for the active window. Discriminated on `state` so an
// un-sourced meter (egress/object-storage before its sampler is wired) is
// explicitly unmetered rather than a fabricated 0:
//   metered   - measured; carries used/limit/pct/status/overage
//   unmetered - no data source yet; the UI shows "not yet metered", never a value
export type MeterView =
  | {
      state: "metered";
      kind: MeterKind;
      unit: MeterUnit;
      used: number;
      // null = measured but ungranted (no cap): status is "ok", pct is null.
      // A number = the granted allowance for this window.
      limit: number | null;
      // Percentage of the allowance used (0-100), or null when there is no cap.
      pct: number | null;
      status: MeterStatus;
      // Amount used beyond the allowance in the meter's unit; 0 when under.
      overage: number;
    }
  | {
      state: "unmetered";
      kind: MeterKind;
      unit: MeterUnit;
    };

// One app's share of the workspace's usage for a given meter over the window.
// `app` is the product noun - a hidden 1:1 project is surfaced as an app.
// pct is the share of the workspace
// total for `kind` (0-100).
export type UsageByApp = {
  appId: string;
  appName: string;
  appSlug: string;
  kind: MeterKind;
  unit: MeterUnit;
  used: number;
  pct: number;
};

// The whole Usage page payload for a workspace, in tenant-facing vocabulary.
// `plan`/`window` are null while the workspace is still being provisioned (no
// active host resolved yet), mirroring the WorkspaceLimits null contract so the
// consumer renders "being provisioned" rather than an empty page.
export type WorkspaceUsage = {
  plan: ClusterTier | null;
  window: UsageWindow | null;
  meters: MeterView[];
  byApp: UsageByApp[];
  // Meters whose status is near-limit or over-limit (the "Meters near limit" view).
  nearLimitCount: number;
  // Active self-imposed spend caps + their current standing (opt-in, per meter).
  // Empty when the tenant has set none. Read-only here; set via the spend-cap
  // write surfaces.
  spendCaps: SpendCapView[];
};

const PCT = 100;

function deriveMeterStatus(used: number, limit: number): MeterStatus {
  if (used > limit) return METER_STATUS["over-limit"];
  if (limit > 0 && (used / limit) * PCT >= METER_NEAR_LIMIT_PCT) {
    return METER_STATUS["near-limit"];
  }
  return METER_STATUS.ok;
}

// Assemble one MeterView per meter kind from measured values + the grant set.
// A kind absent from `used` is unmetered (no data source); a measured kind with
// no grant is uncapped (limit null, status ok); a measured kind with a grant
// gets pct/status/overage against its allowance. Pure - the single derivation
// shared by the HTTP route and the get_usage MCP tool so web and agents agree.
export function assembleMeterViews(
  used: Partial<Record<MeterKind, number>>,
  grants: GrantSet,
): MeterView[] {
  const grantByKind = new Map(grants.map((g) => [g.meterKind, g]));
  return METER_KINDS.map((kind): MeterView => {
    const unit = METER_KIND_UNITS[kind];
    const value = used[kind];
    if (value === undefined) return { state: "unmetered", kind, unit };
    const grant = grantByKind.get(kind);
    if (!grant) {
      return {
        state: "metered",
        kind,
        unit,
        used: value,
        limit: null,
        pct: null,
        status: METER_STATUS.ok,
        overage: 0,
      };
    }
    const limit = grant.allowance;
    return {
      state: "metered",
      kind,
      unit,
      used: value,
      limit,
      pct: limit > 0 ? Math.min(PCT, Math.round((value / limit) * PCT)) : null,
      status: deriveMeterStatus(value, limit),
      overage: Math.max(0, value - limit),
    };
  });
}

// Input for the "Request limit increase" action (Usage page + the
// request_limit_increase MCP tool). meterKind is optional - a null/omitted kind
// is a general request. requestedLimit is the desired new limit for that meter,
// in the meter's CANONICAL unit (METER_KIND_UNITS: vcpu-hour, byte-hour, minute,
// byte) so it lines up with MeterView.limit; only meaningful alongside a
// meterKind (the UI shows it only then). `note` carries the tenant's
// justification (AWS/GCP quota pattern: current -> desired value -> why). Shared
// by the HTTP body and the MCP tool so web and agents validate identically.
export const limitIncreaseRequestInputSchema = z.object({
  meterKind: z.enum(METER_KINDS).nullish(),
  requestedLimit: z.number().positive().nullish(),
  note: z.string().trim().min(1).max(2000),
});
export type LimitIncreaseRequestInput = z.infer<
  typeof limitIncreaseRequestInputSchema
>;

// Meters currently near-limit or over-limit (the "Meters near limit" tile).
export function countMetersNearLimit(meters: MeterView[]): number {
  return meters.filter(
    (m) =>
      m.state === "metered" &&
      (m.status === METER_STATUS["near-limit"] ||
        m.status === METER_STATUS["over-limit"]),
  ).length;
}
