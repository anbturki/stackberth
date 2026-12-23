export const ENV_VAR_LEVELS = ["project", "environment", "service"] as const;
export type EnvVarLevel = (typeof ENV_VAR_LEVELS)[number];
