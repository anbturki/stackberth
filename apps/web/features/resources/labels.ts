import {
  NETWORK_SCOPES,
  type NetworkScope,
} from "@aliturki/stackberth-common/schemas";

export const NETWORK_SCOPE_OPTIONS: Array<{
  value: NetworkScope;
  label: string;
}> = [
  {
    value: NETWORK_SCOPES.PUBLIC,
    label: "Public - reachable from the internet",
  },
  {
    value: NETWORK_SCOPES.PROJECT,
    label: "Project - only this project",
  },
  {
    value: NETWORK_SCOPES.WORKSPACE,
    label: "Workspace - anything in your workspace",
  },
];

export const NETWORK_SCOPE_LABEL: Record<NetworkScope, string> = {
  [NETWORK_SCOPES.PUBLIC]: "Public",
  [NETWORK_SCOPES.PROJECT]: "Project",
  [NETWORK_SCOPES.WORKSPACE]: "Workspace",
};
