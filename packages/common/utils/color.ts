export type AccentHueChroma = {
  hue: number;
  chroma: number;
};

const DEFAULT_OKLCH_CHROMA = 0.13;

function expandShortHex(hex: string): string | null {
  if (hex.length === 4) {
    const r = hex[1];
    const g = hex[2];
    const b = hex[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (hex.length === 7) return hex;
  return null;
}

export function hexToAccent(hex: string): AccentHueChroma | null {
  if (!hex.startsWith("#")) return null;
  const full = expandShortHex(hex);
  if (!full) return null;
  const r = Number.parseInt(full.slice(1, 3), 16);
  const g = Number.parseInt(full.slice(3, 5), 16);
  const b = Number.parseInt(full.slice(5, 7), 16);
  if (![r, g, b].every((v) => Number.isFinite(v) && v >= 0 && v <= 255)) {
    return null;
  }

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let hue = 0;
  if (delta !== 0) {
    if (max === rn) hue = ((gn - bn) / delta) % 6;
    else if (max === gn) hue = (bn - rn) / delta + 2;
    else hue = (rn - gn) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  // Saturation modulates the oklch chroma so pastel brand colors don't oversaturate.
  const lightness = (max + min) / 2;
  const saturation =
    delta === 0 ? 0 : delta / (lightness > 0.5 ? 2 - max - min : max + min);
  const chroma = Math.max(
    0.02,
    Math.min(DEFAULT_OKLCH_CHROMA, saturation * DEFAULT_OKLCH_CHROMA),
  );

  return {
    hue: Math.round(hue * 100) / 100,
    chroma: Math.round(chroma * 1000) / 1000,
  };
}
