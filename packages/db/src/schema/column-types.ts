import { customType } from "drizzle-orm/pg-core";

// Postgres bytea <-> Node Buffer. postgres-js returns Uint8Array; normalise
// to Buffer on read so callers can use Buffer APIs directly.
export const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
  toDriver(value) {
    return value;
  },
  fromDriver(value) {
    return Buffer.from(value);
  },
});
