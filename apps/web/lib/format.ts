import { format, formatDistanceToNow, parseISO } from "date-fns";

// Eden treaty auto-deserializes ISO date strings into Date objects on the
// client side, so callers can pass either. Server-component callers that
// hit @aliturki/stackberth-db directly also pass Date.
export function formatDateTime(
  value: string | Date | null | undefined,
): string {
  if (!value) return "-";
  const date = value instanceof Date ? value : parseISO(value);
  return format(date, "PPp");
}

export function formatRelativeTime(
  value: string | Date | null | undefined,
): string {
  if (!value) return "never";
  const date = value instanceof Date ? value : parseISO(value);
  return formatDistanceToNow(date, { addSuffix: true });
}
