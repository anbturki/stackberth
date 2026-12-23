"use server";

import { headers } from "next/headers";
import { approveAdminDeviceAuth, denyAdminDeviceAuth } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export type DeviceAuthActionResult =
  | { ok: true; hostClusterSlug?: string; hostClusterId?: string }
  | { ok: false; message: string };

export async function approveAction(
  userCode: string,
): Promise<DeviceAuthActionResult> {
  const reqHeaders = await headers();
  const res = await approveAdminDeviceAuth(
    { userCode },
    { headers: reqHeaders },
  );
  if (res.error) return { ok: false, message: extractApiError(res.error) };
  return {
    ok: true,
    hostClusterSlug: res.data?.hostClusterSlug,
    hostClusterId: res.data?.hostClusterId,
  };
}

export async function denyAction(
  userCode: string,
): Promise<DeviceAuthActionResult> {
  const reqHeaders = await headers();
  const res = await denyAdminDeviceAuth({ userCode }, { headers: reqHeaders });
  if (res.error) return { ok: false, message: extractApiError(res.error) };
  return { ok: true };
}
