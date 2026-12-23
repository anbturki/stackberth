import type { MeterUnit } from "@aliturki/stackberth-common/constants";

// Product-friendly formatting for meter values. bytes / byte-hours scale to
// GB/TB(-hr) (decimal, matching product convention); vCPU-hours and minutes keep
// their unit with thousands separators. Single source shared by the summary
// tiles, meters table, and by-app list so every surface reads identically.

const BYTE_TIERS = [
  { threshold: 1e12, suffix: "TB" },
  { threshold: 1e9, suffix: "GB" },
  { threshold: 1e6, suffix: "MB" },
  { threshold: 1e3, suffix: "KB" },
] as const;

function scaleBytes(n: number): { value: number; suffix: string } {
  for (const tier of BYTE_TIERS) {
    if (n >= tier.threshold) {
      return { value: n / tier.threshold, suffix: tier.suffix };
    }
  }
  return { value: n, suffix: "B" };
}

function formatNumber(n: number, maxFractionDigits: number): string {
  return n.toLocaleString("en-US", {
    maximumFractionDigits: maxFractionDigits,
  });
}

const VCPU_DECIMAL_THRESHOLD = 100;

export type FormattedMeterValue = { value: string; unit: string };

export function formatMeterValue(
  used: number,
  unit: MeterUnit,
): FormattedMeterValue {
  switch (unit) {
    case "vcpu-hour":
      return {
        value: formatNumber(used, used < VCPU_DECIMAL_THRESHOLD ? 1 : 0),
        unit: "vCPU-hr",
      };
    case "minute":
      return { value: formatNumber(Math.round(used), 0), unit: "min" };
    case "byte": {
      const scaled = scaleBytes(used);
      return { value: formatNumber(scaled.value, 1), unit: scaled.suffix };
    }
    case "byte-hour": {
      const scaled = scaleBytes(used);
      return {
        value: formatNumber(scaled.value, 1),
        unit: `${scaled.suffix}-hr`,
      };
    }
    default: {
      const exhaustive: never = unit;
      throw new Error(`unhandled meter unit: ${String(exhaustive)}`);
    }
  }
}

// Combined "value unit" for inline use, e.g. "1,842 vCPU-hr".
export function formatMeterAmount(used: number, unit: MeterUnit): string {
  const formatted = formatMeterValue(used, unit);
  return `${formatted.value} ${formatted.unit}`;
}

// Stable per-meter unit for the "request limit increase" number input: a FIXED
// unit (not the dynamically-scaled display, which flips GB<->TB), so the value
// the user types is unambiguous. `perCanonical` converts that input unit to the
// meter's canonical unit (METER_KIND_UNITS) stored on MeterView.limit.
export const METER_INPUT_UNIT: Record<
  MeterUnit,
  { label: string; perCanonical: number }
> = {
  "vcpu-hour": { label: "vCPU-hr", perCanonical: 1 },
  "byte-hour": { label: "GB-hr", perCanonical: 1_000_000_000 },
  minute: { label: "min", perCanonical: 1 },
  byte: { label: "GB", perCanonical: 1_000_000_000 },
};

// A canonical meter amount rendered in its stable input unit (e.g. "1,500 GB-hr"),
// so the "current limit" reference matches the unit the user types into.
export function formatInInputUnit(canonical: number, unit: MeterUnit): string {
  const { label, perCanonical } = METER_INPUT_UNIT[unit];
  const value = (canonical / perCanonical).toLocaleString("en-US", {
    maximumFractionDigits: 1,
  });
  return `${value} ${label}`;
}
