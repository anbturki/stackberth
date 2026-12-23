import {
  LIMIT_INCREASE_REQUEST_STATUS,
  type LimitIncreaseRequestStatus,
  type MeterKind,
} from "@aliturki/stackberth-common/constants";
import { createId } from "@paralleldrive/cuid2";
import {
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

// A tenant's "request limit increase" from the Usage page. Durable so a platform
// admin can review and action it out of band. `meterKind` is optional (null = a
// general request); `note` is the tenant's justification. `status` opens at
// "open" (value space in LIMIT_INCREASE_REQUEST_STATUSES) and an admin later
// resolves/declines it. `createdBy` is the requesting user id.
export const limitIncreaseRequest = pgTable(
  "limit_increase_request",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    meterKind: text("meter_kind").$type<MeterKind>(),
    // Desired new limit for `meterKind`, in that meter's canonical unit
    // (METER_KIND_UNITS). Null = a general request with no specific number.
    requestedLimit: doublePrecision("requested_limit"),
    note: text("note").notNull(),
    status: text("status")
      .$type<LimitIncreaseRequestStatus>()
      .notNull()
      .default(LIMIT_INCREASE_REQUEST_STATUS.open),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("limit_increase_request_org_idx").on(t.organizationId),
    index("limit_increase_request_status_idx").on(t.status),
  ],
);

export type LimitIncreaseRequestRow = typeof limitIncreaseRequest.$inferSelect;
export type NewLimitIncreaseRequestRow =
  typeof limitIncreaseRequest.$inferInsert;
