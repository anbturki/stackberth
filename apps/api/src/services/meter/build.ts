import { METER_KIND } from "@aliturki/stackberth-common/constants";
import { usageRepository } from "@aliturki/stackberth-db";
import type { MeterSource } from "./types";

const SECONDS_PER_MINUTE = 60;

// Build minutes consumed in the window, from our own build-job lifecycle
// timestamps (honestly-owned event data, not a metrics pipeline). One query;
// the repository returns raw seconds and this maps to the meter's canonical
// "minute" unit.
export const buildMinutesSource: MeterSource = {
  kinds: [METER_KIND["build-minutes"]],
  async resolve(ctx) {
    const seconds = await usageRepository.buildSeconds(ctx.orgId, ctx.window);
    return {
      [METER_KIND["build-minutes"]]: { used: seconds / SECONDS_PER_MINUTE },
    };
  },
};
