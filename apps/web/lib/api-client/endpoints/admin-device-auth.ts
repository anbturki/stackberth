import type {
  ApproveDeviceInput,
  DenyDeviceInput,
} from "@aliturki/stackberth-common/schemas";
import { api } from "../client";
import { type FetchOptions, withHeaders } from "./_helpers";

export const getAdminDeviceAuthByCode = (
  userCode: string,
  options?: FetchOptions,
) =>
  api.api.admin["device-auth"]
    ["by-code"]({ userCode })
    .get(withHeaders(options));

export const approveAdminDeviceAuth = (
  body: ApproveDeviceInput,
  options?: FetchOptions,
) => api.api.admin["device-auth"].approve.post(body, withHeaders(options));

export const denyAdminDeviceAuth = (
  body: DenyDeviceInput,
  options?: FetchOptions,
) => api.api.admin["device-auth"].deny.post(body, withHeaders(options));
