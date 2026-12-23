export const STATUS_TONES = ["ok", "warn", "err", "info", "idle"] as const;
export type StatusTone = (typeof STATUS_TONES)[number];

// Strata status palette (globals.css --ok/--warn/--err/--info/--idle) as a
// filled, borderless badge. border-transparent neutralizes the shadcn outline
// variant so the fill matches the design's .badge-* variants.
export const STATUS_TONE_BADGE: Record<StatusTone, string> = {
  ok: "border-transparent bg-ok-bg text-ok",
  warn: "border-transparent bg-warn-bg text-warn",
  err: "border-transparent bg-err-bg text-err",
  info: "border-transparent bg-info-bg text-info",
  idle: "border-transparent bg-idle-bg text-muted-foreground",
};

// Solid fill for status dots / progress fills / led swatches.
export const STATUS_TONE_DOT: Record<StatusTone, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  err: "bg-err",
  info: "bg-info",
  idle: "bg-idle",
};

// Foreground color for status icons / text.
export const STATUS_TONE_TEXT: Record<StatusTone, string> = {
  ok: "text-ok",
  warn: "text-warn",
  err: "text-err",
  info: "text-info",
  idle: "text-muted-foreground",
};

// Tinted panel: subtle border + faint fill + toned text, for outcome/callout cards.
export const STATUS_TONE_PANEL: Record<StatusTone, string> = {
  ok: "border-ok/30 bg-ok-bg text-ok",
  warn: "border-warn/30 bg-warn-bg text-warn",
  err: "border-err/30 bg-err-bg text-err",
  info: "border-info/30 bg-info-bg text-info",
  idle: "border-idle/30 bg-idle-bg text-muted-foreground",
};
