"use client";

import {
  MANAGED_SERVICE_STATUS,
  type ManagedServiceStatus,
} from "@aliturki/stackberth-common/schemas";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

const TERMINAL: readonly ManagedServiceStatus[] = [
  MANAGED_SERVICE_STATUS.HEALTHY,
  MANAGED_SERVICE_STATUS.FAILED,
  MANAGED_SERVICE_STATUS.SUPERSEDED,
];

const POLL_MS = 3000;

// While a managed service is still provisioning (pending/syncing), re-run the
// server component every few seconds so the status advances live. Stops once
// the status is terminal.
export function ProvisioningPoller({
  status,
}: {
  status: ManagedServiceStatus;
}) {
  const router = useRouter();
  useEffect(() => {
    if (TERMINAL.includes(status)) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [status, router]);
  return null;
}
