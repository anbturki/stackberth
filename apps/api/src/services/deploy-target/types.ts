import type {
  DeployTargetKind,
  IngressClass,
} from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import type { k8s } from "@aliturki/stackberth-core/clients";
import type { EnvironmentRow, ProjectRow } from "@aliturki/stackberth-db";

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
