import type { MeterKind } from "@aliturki/stackberth-common/constants";
import { createId } from "@paralleldrive/cuid2";
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

// A tenant's self-imposed spend cap on one meter (Vercel spend-management model,
// the Denial-of-Wallet defense). Opt-in and per meter kind: at
// most one row per (org, meterKind). `capAmount` is the ceiling in the meter's
// canonical unit (METER_KIND_UNITS). `pauseAtCap` gates the scale-to-zero stop
// action and defaults false (a cap only alerts unless the tenant opts into
// pausing). `notifiedThreshold` + `notifiedWindowStart` are the alert-dedup state
// the periodic reconcile writes so a crossing is announced once per window, not
// every poll; a stored window start older than the current reset window means the
// state is stale and the meter starts the new window un-notified.
export const spendCap = pgTable(
  "spend_cap",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    meterKind: text("meter_kind").$type<MeterKind>().notNull(),
    capAmount: doublePrecision("cap_amount").notNull(),
    pauseAtCap: boolean("pause_at_cap").notNull().default(false),
    notifiedThreshold: integer("notified_threshold"),
    notifiedWindowStart: timestamp("notified_window_start", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("spend_cap_org_meter_uq").on(t.organizationId, t.meterKind)],
);

export type SpendCapRow = typeof spendCap.$inferSelect;
export type NewSpendCapRow = typeof spendCap.$inferInsert;
