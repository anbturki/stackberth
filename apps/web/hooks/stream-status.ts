export const STREAM_STATUS = {
  CONNECTING: "connecting",
  OPEN: "open",
  ERROR: "error",
  CLOSED: "closed",
} as const;

export type StreamStatus = (typeof STREAM_STATUS)[keyof typeof STREAM_STATUS];
