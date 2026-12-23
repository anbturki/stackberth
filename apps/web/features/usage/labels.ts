import {
  METER_KIND,
  type MeterKind,
} from "@aliturki/stackberth-common/constants";

export const METER_KIND_LABEL: Record<MeterKind, string> = {
  [METER_KIND.compute]: "Compute",
  [METER_KIND.memory]: "Memory",
  [METER_KIND["build-minutes"]]: "Build minutes",
  [METER_KIND.egress]: "Egress",
  [METER_KIND["object-storage"]]: "Object storage",
};
