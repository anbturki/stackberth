import type { EnvironmentRow, ProjectRow } from "@stackberth/db";
import type {
  DeployTargetKind,
  IngressClass,
} from "stackberth-common/constants";
import type { OrgId } from "stackberth-common/schemas";
import type { k8s } from "stackberth-core/clients";

export type DeployTargetContext = {
  orgId: OrgId;
  project: ProjectRow;
  env?: EnvironmentRow;
};

// The resolved place a service's workloads are applied. Adapters fill `client`
// + `namespace`; callers apply manifests through the port interface.
export type ResolvedDeployTarget = {
  kind: DeployTargetKind;
  client: k8s.K8sClient;
  namespace: string;
  ingressClassName: IngressClass;
  ensureScaffold(): Promise<void>;
};

export interface DeployTargetAdapter {
  resolve(ctx: DeployTargetContext): Promise<ResolvedDeployTarget>;
}
