"use client";

import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";

// Server (container UTC) and client (browser local TZ) produce different
// strings from the same Date, causing a hydration mismatch. Render a stable
// placeholder during SSR; upgrade after mount.
export function ClientDateTime({
  value,
}: {
  value: string | Date | null | undefined;
}) {
  const [text, setText] = useState<string>("-");
  useEffect(() => {
    setText(formatDateTime(value));
  }, [value]);
  return <span suppressHydrationWarning>{text}</span>;
}
