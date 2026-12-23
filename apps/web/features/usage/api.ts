import type { MeterKind } from "@aliturki/stackberth-common/constants";
import type {
  LimitIncreaseRequestInput,
  SpendCapInput,
  WorkspaceUsage,
} from "@aliturki/stackberth-common/schemas";
import {
  getWorkspaceUsage,
  removeSpendCap,
  requestLimitIncrease,
  setSpendCap,
} from "@/lib/api-client";
import { unwrapApi } from "@/lib/api-error";

export const usageKeys = {
  all: ["usage"] as const,
  workspace: ["usage", "workspace"] as const,
} as const;

export const usageApi = {
  get: () => unwrapApi(getWorkspaceUsage()) as Promise<WorkspaceUsage>,
  requestLimitIncrease: (body: LimitIncreaseRequestInput) =>
    unwrapApi(requestLimitIncrease(body)),
  setSpendCap: (body: SpendCapInput) => unwrapApi(setSpendCap(body)),
  removeSpendCap: (meterKind: MeterKind) =>
    unwrapApi(removeSpendCap(meterKind)),
} as const;
