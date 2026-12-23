"use server";

import type {
  HostClusterDeleteReport,
  InstallAddonInput,
  UpdateHostClusterInput,
} from "@aliturki/stackberth-common/schemas";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  bootstrapAdminHostCluster,
  deleteAdminHostCluster,
  deleteAdminHostClusterNode,
  installAdminHostClusterAddon,
  installRecommendedAdminHostClusterAddons,
  issueAdminHostClusterJoinKey,
  reconcileAdminHostClusterCapacity,
  uninstallAdminHostClusterAddon,
  updateAdminHostCluster,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export type ActionResult<T = undefined> =
  | (T extends undefined ? { ok: true } : { ok: true; data: T })
  | { ok: false; message: string };

// Eden-inferred shape of the reconcile-capacity response body (the result type
// lives server-side; the treaty contract carries it to the web layer).
export type CapacityReconcileResult = NonNullable<
  Awaited<ReturnType<typeof reconcileAdminHostClusterCapacity>>["data"]
>;

export type BootstrapResult =
  | { ok: true; state: string; tailscaleOauthClientSecret: string }
  | { ok: false; message: string };

// The api persists bootstrap-failure detail to the row itself, so on a clean
// transport response we read the new `bootstrapState`/`bootstrapError`.
// Success returns the one-time OAuth client secret for the caller to display.
export async function bootstrapHostClusterAction(
  id: string,
): Promise<BootstrapResult> {
  const reqHeaders = await headers();
  const res = await bootstrapAdminHostCluster(id, { headers: reqHeaders });
  revalidatePath(`/admin/host-clusters/${id}`);
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  const row = res.data;
  if (row.bootstrapState === "failed") {
    return {
      ok: false,
      message: row.bootstrapError ?? "bootstrap failed (no detail)",
    };
  }
  if (!row.tailscaleOauthClientSecret) {
    return {
      ok: false,
      message: "bootstrap returned no Tailscale OAuth client secret",
    };
  }
  return {
    ok: true,
    state: row.bootstrapState,
    tailscaleOauthClientSecret: row.tailscaleOauthClientSecret,
  };
}

export async function updateHostClusterAction(
  id: string,
  input: UpdateHostClusterInput,
): Promise<ActionResult> {
  const reqHeaders = await headers();
  const res = await updateAdminHostCluster(id, input, { headers: reqHeaders });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  revalidatePath(`/admin/host-clusters/${id}`);
  revalidatePath("/admin/host-clusters");
  return { ok: true };
}

export async function reconcileCapacityAction(
  id: string,
  dryRun: boolean,
): Promise<ActionResult<CapacityReconcileResult>> {
  const reqHeaders = await headers();
  const res = await reconcileAdminHostClusterCapacity(
    id,
    { dryRun },
    { headers: reqHeaders },
  );
  if (res.error || !res.data) {
    return { ok: false, message: extractApiError(res.error) };
  }
  if (!dryRun) revalidatePath(`/admin/host-clusters/${id}`);
  return { ok: true, data: res.data };
}

export async function deleteHostClusterAction(
  id: string,
): Promise<ActionResult<HostClusterDeleteReport>> {
  const reqHeaders = await headers();
  const res = await deleteAdminHostCluster(id, { headers: reqHeaders });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  revalidatePath("/admin/host-clusters");
  return { ok: true, data: res.data };
}

export async function deleteHostClusterNodeAction(
  hostId: string,
  nodeId: string,
): Promise<ActionResult> {
  const reqHeaders = await headers();
  const res = await deleteAdminHostClusterNode(hostId, nodeId, {
    headers: reqHeaders,
  });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  revalidatePath(`/admin/host-clusters/${hostId}`);
  return { ok: true };
}

export async function installAddonAction(
  hostId: string,
  input: InstallAddonInput,
): Promise<ActionResult> {
  const reqHeaders = await headers();
  const res = await installAdminHostClusterAddon(hostId, input, {
    headers: reqHeaders,
  });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  return { ok: true };
}

export async function installRecommendedAddonsAction(
  hostId: string,
): Promise<ActionResult<{ installedCount: number; skippedCount: number }>> {
  const reqHeaders = await headers();
  const res = await installRecommendedAdminHostClusterAddons(hostId, {
    headers: reqHeaders,
  });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  return {
    ok: true,
    data: {
      installedCount: res.data?.installed.length ?? 0,
      skippedCount: res.data?.skipped.length ?? 0,
    },
  };
}

export async function uninstallAddonAction(
  hostId: string,
  addonId: string,
): Promise<ActionResult> {
  const reqHeaders = await headers();
  const res = await uninstallAdminHostClusterAddon(hostId, addonId, {
    headers: reqHeaders,
  });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  return { ok: true };
}

export type JoinKeyResult =
  | { ok: true; tailscaleTag: string; authKey: string; expirySeconds: number }
  | { ok: false; message: string };

// Reveal-on-demand: the key is issued fresh per call and never stored, so
// there is no cache to revalidate here.
export async function issueHostClusterJoinKeyAction(
  id: string,
): Promise<JoinKeyResult> {
  const reqHeaders = await headers();
  const res = await issueAdminHostClusterJoinKey(id, { headers: reqHeaders });
  if (res.error) {
    return { ok: false, message: extractApiError(res.error) };
  }
  return { ok: true, ...res.data };
}
