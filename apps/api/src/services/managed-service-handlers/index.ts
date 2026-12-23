import {
  MANAGED_SERVICE_KIND,
  type ManagedServiceKind,
} from "@aliturki/stackberth-common/schemas";
import { objectStoreHandler } from "./object-store.handler";
import { postgresHandler } from "./postgres.handler";
import { redisHandler } from "./redis.handler";
import type { ManagedKindHandler } from "./types";

export const HANDLERS: Record<ManagedServiceKind, ManagedKindHandler> = {
  [MANAGED_SERVICE_KIND.POSTGRES]: postgresHandler,
  [MANAGED_SERVICE_KIND.REDIS]: redisHandler,
  [MANAGED_SERVICE_KIND.OBJECT_STORE]: objectStoreHandler,
};

export type {
  ApplyContext,
  ApplyResult,
  ManagedCredentialKind,
  ManagedKindHandler,
} from "./types";
export { MANAGED_CREDENTIAL_KIND } from "./types";
