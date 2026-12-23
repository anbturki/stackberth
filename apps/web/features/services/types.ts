import type { ServiceRuntimeState } from "@aliturki/stackberth-common/constants";
import type { Service } from "@aliturki/stackberth-common/schemas";

// Shape of the runtime block GET /api/services/:id enriches on top of
// the bare Service row. Lives next to the views that consume it.
export type EnrichedService = Service & {
  hostname: string | null;
  deployStatus: string | null;
  productionEnvironmentId: string | null;
  runtime: {
    state: ServiceRuntimeState;
    message: string | null;
  };
};
