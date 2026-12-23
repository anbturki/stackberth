// Re-export all schema concerns. Better Auth's drizzle adapter inspects
// the merged module via the db client's `schema` option to look up tables
// by name (`user`, `session`, etc.).

export * from "./auth";
export * from "./build-jobs";
export * from "./build-steps";
export * from "./cluster-bootstrap-events";
export * from "./cluster-bootstrap-tokens";
export * from "./cluster-nodes";
export * from "./clusters";
export * from "./device-auth-intents";
export * from "./environment-env-vars";
export * from "./environments";
export * from "./github-webhook-events";
export * from "./host-cluster-addon-events";
export * from "./host-cluster-addons";
export * from "./host-clusters";
export * from "./limit-increase-requests";
export * from "./managed-services";
export * from "./mcp-workspace-selection";
export * from "./organization-secret-dek";
export * from "./project-env-vars";
export * from "./projects";
export * from "./providers";
export * from "./service-deploy-tokens";
export * from "./service-deploys";
export * from "./service-env-vars";
export * from "./services";
export * from "./spend-caps";
export * from "./template-instances";
export * from "./template-versions";
export * from "./templates";
export * from "./tenant-keyring";
export * from "./tenants";
