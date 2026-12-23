import { z } from "zod";
import { cpuQty, memQty, storageQty } from "../managed-service/shared";
import { envVarKeySchema } from "../service-env-var";

export const templatePortSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(15)
    .regex(/^[a-z][a-z0-9-]*$/, {
      message:
        "port name must be lowercase alphanumeric + hyphens, start with letter",
    }),
  containerPort: z.number().int().min(1).max(65535),
  protocol: z.enum(["TCP", "UDP"]).default("TCP"),
});
export type TemplatePort = z.infer<typeof templatePortSchema>;

export const templateEnvFromSchema = z.discriminatedUnion("from", [
  z.object({ from: z.literal("literal"), value: z.string() }),
  z.object({ from: z.literal("secret"), secretKey: z.string().min(1) }),
]);
export type TemplateEnvFrom = z.infer<typeof templateEnvFromSchema>;

export const templateEnvSchema = z.object({
  name: envVarKeySchema,
  value: templateEnvFromSchema,
});
export type TemplateEnv = z.infer<typeof templateEnvSchema>;

export const templateStorageSchema = z.object({
  size: storageQty,
  mountPath: z.string().startsWith("/"),
});
export type TemplateStorage = z.infer<typeof templateStorageSchema>;

// Memory request == limit at synth (tenant LimitRange ratio invariant).
export const templateResourcesSchema = z.object({
  requestsCpu: cpuQty.default("100m"),
  limitsMemory: memQty.default("512Mi"),
});
export type TemplateResources = z.infer<typeof templateResourcesSchema>;

export const templateConnectionEnvEntrySchema = z.object({
  envKey: envVarKeySchema,
  valueFrom: z.string().min(1),
});
export type TemplateConnectionEnvEntry = z.infer<
  typeof templateConnectionEnvEntrySchema
>;

export const templateGeneratedSecretSchema = z.object({
  key: z.string().min(1),
  strategy: z.enum(["strongPassword"]),
});
export type TemplateGeneratedSecret = z.infer<
  typeof templateGeneratedSecretSchema
>;

export const templateProbeActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("exec"), command: z.array(z.string()).min(1) }),
  z.object({
    kind: z.literal("httpGet"),
    path: z.string().startsWith("/"),
    port: z.number().int().min(1).max(65535),
  }),
  z.object({
    kind: z.literal("tcpSocket"),
    port: z.number().int().min(1).max(65535),
  }),
]);
export type TemplateProbeAction = z.infer<typeof templateProbeActionSchema>;

export const templatePodSecurityContextSchema = z.object({
  fsGroup: z.number().int().min(0).max(65535).optional(),
  runAsUser: z.number().int().min(0).max(65535).optional(),
  runAsGroup: z.number().int().min(0).max(65535).optional(),
  runAsNonRoot: z.boolean().optional(),
});
export type TemplatePodSecurityContext = z.infer<
  typeof templatePodSecurityContextSchema
>;

export const templateProbeSchema = z.object({
  action: templateProbeActionSchema,
  initialDelaySeconds: z.number().int().min(0).max(600).optional(),
  periodSeconds: z.number().int().min(1).max(600).optional(),
  timeoutSeconds: z.number().int().min(1).max(60).optional(),
  failureThreshold: z.number().int().min(1).max(20).optional(),
  successThreshold: z.number().int().min(1).max(20).optional(),
});
export type TemplateProbe = z.infer<typeof templateProbeSchema>;

export const templateSpecSchema = z.object({
  image: z.string().min(1),
  command: z.array(z.string()).optional(),
  args: z.array(z.string()).optional(),
  ports: z.array(templatePortSchema).default([]),
  env: z.array(templateEnvSchema).default([]),
  storage: templateStorageSchema.optional(),
  resources: templateResourcesSchema.default({
    requestsCpu: "100m",
    limitsMemory: "512Mi",
  }),
  readinessProbe: templateProbeSchema.optional(),
  livenessProbe: templateProbeSchema.optional(),
  podSecurityContext: templatePodSecurityContextSchema.optional(),
  connectionEnvSchema: z.array(templateConnectionEnvEntrySchema).default([]),
  generatedSecrets: z.array(templateGeneratedSecretSchema).default([]),
});
export type TemplateSpec = z.infer<typeof templateSpecSchema>;
