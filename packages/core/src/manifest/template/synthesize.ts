import type {
  TemplateEnv,
  TemplatePodSecurityContext,
  TemplatePort,
  TemplateProbe,
  TemplateStorage,
} from "@aliturki/stackberth-common/schemas";
import type {
  KubernetesObject,
  V1Container,
  V1Deployment,
  V1EnvVar,
  V1PodSecurityContext,
  V1Probe,
  V1Secret,
  V1Service,
  V1ServicePort,
  V1StatefulSet,
} from "@kubernetes/client-node";
import { TEMPLATE_INSTANCE_OWNERSHIP_LABEL } from "../managed-kinds";
import {
  TEMPLATE_DATA_VOLUME,
  type TemplateSynthesisInput,
  templateAuthSecretName,
} from "./types";

function templateInstanceLabels(
  input: TemplateSynthesisInput,
): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.instance.slug,
    "app.kubernetes.io/managed-by": "stackberth-console",
    "app.kubernetes.io/component": "template-instance",
    [TEMPLATE_INSTANCE_OWNERSHIP_LABEL]: input.instance.id,
    "stackberth.dev/org-id": input.organization.id,
    "stackberth.dev/org-slug": input.organization.slug,
    "stackberth.dev/project-slug": input.project.slug,
  };
}

function templateInstanceSelector(
  input: TemplateSynthesisInput,
): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.instance.slug,
    "app.kubernetes.io/component": "template-instance",
  };
}

// Apply order: Secret -> Service -> Workload. Service before workload so
// the in-cluster DNS name resolves by the time the pod boots; templates
// that advertise themselves by their service name (e.g. Redpanda's
// --advertise-rpc-addr) otherwise crash on first start with "Not found"
// before kube-dns has a chance to publish the record.
export function synthesizeTemplateInstance(
  input: TemplateSynthesisInput,
): KubernetesObject[] {
  const objects: KubernetesObject[] = [];
  if (Object.keys(input.resolvedSecrets).length > 0) {
    objects.push(synthesizeTemplateSecret(input));
  }
  if (input.spec.ports.length > 0) {
    objects.push(synthesizeTemplateService(input));
  }
  objects.push(
    input.spec.storage
      ? synthesizeTemplateStatefulSet(input, input.spec.storage)
      : synthesizeTemplateDeployment(input),
  );
  return objects;
}

function synthesizeTemplateSecret(input: TemplateSynthesisInput): V1Secret {
  return {
    apiVersion: "v1",
    kind: "Secret",
    type: "Opaque",
    metadata: {
      name: templateAuthSecretName(input.instance.slug),
      namespace: input.instance.namespace,
      labels: templateInstanceLabels(input),
    },
    stringData: input.resolvedSecrets,
  };
}

function synthesizeTemplateStatefulSet(
  input: TemplateSynthesisInput,
  storage: TemplateStorage,
): V1StatefulSet {
  const labels = templateInstanceLabels(input);
  const selector = templateInstanceSelector(input);

  return {
    apiVersion: "apps/v1",
    kind: "StatefulSet",
    metadata: {
      name: input.instance.slug,
      namespace: input.instance.namespace,
      labels,
    },
    spec: {
      serviceName: input.instance.slug,
      replicas: 1,
      selector: { matchLabels: selector },
      template: {
        metadata: { labels },
        spec: {
          containers: [
            renderContainer(input, [
              { name: TEMPLATE_DATA_VOLUME, mountPath: storage.mountPath },
            ]),
          ],
          ...(input.spec.podSecurityContext && {
            securityContext: renderPodSecurityContext(
              input.spec.podSecurityContext,
            ),
          }),
        },
      },
      volumeClaimTemplates: [
        {
          metadata: { name: TEMPLATE_DATA_VOLUME },
          spec: {
            accessModes: ["ReadWriteOnce"],
            resources: { requests: { storage: storage.size } },
          },
        },
      ],
    },
  };
}

function synthesizeTemplateDeployment(
  input: TemplateSynthesisInput,
): V1Deployment {
  const labels = templateInstanceLabels(input);
  const selector = templateInstanceSelector(input);

  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: input.instance.slug,
      namespace: input.instance.namespace,
      labels,
    },
    spec: {
      replicas: 1,
      selector: { matchLabels: selector },
      template: {
        metadata: { labels },
        spec: {
          containers: [renderContainer(input, [])],
          ...(input.spec.podSecurityContext && {
            securityContext: renderPodSecurityContext(
              input.spec.podSecurityContext,
            ),
          }),
        },
      },
    },
  };
}

function renderPodSecurityContext(
  ctx: TemplatePodSecurityContext,
): V1PodSecurityContext {
  const out: V1PodSecurityContext = {};
  if (ctx.fsGroup !== undefined) out.fsGroup = ctx.fsGroup;
  if (ctx.runAsUser !== undefined) out.runAsUser = ctx.runAsUser;
  if (ctx.runAsGroup !== undefined) out.runAsGroup = ctx.runAsGroup;
  if (ctx.runAsNonRoot !== undefined) out.runAsNonRoot = ctx.runAsNonRoot;
  return out;
}

function synthesizeTemplateService(input: TemplateSynthesisInput): V1Service {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: input.instance.slug,
      namespace: input.instance.namespace,
      labels: templateInstanceLabels(input),
    },
    spec: {
      type: "ClusterIP",
      selector: templateInstanceSelector(input),
      ports: input.spec.ports.map(renderServicePort),
    },
  };
}

function renderContainer(
  input: TemplateSynthesisInput,
  volumeMounts: { name: string; mountPath: string }[],
): V1Container {
  const slug = input.instance.slug;
  const container: V1Container = {
    name: slug,
    image: input.spec.image,
    imagePullPolicy: "IfNotPresent",
    ports: input.spec.ports.map(renderContainerPort),
    env: [
      ...input.spec.env.map((e) => renderEnvVar(e, slug)),
      ...input.injectedEnv.map((e) => ({ name: e.name, value: e.value })),
    ],
    // Memory request == limit: tenant namespaces enforce
    // maxLimitRequestRatio.memory=1 at admission (namespace-guardrails).
    resources: {
      requests: {
        cpu: input.spec.resources.requestsCpu,
        memory: input.spec.resources.limitsMemory,
      },
      limits: {
        memory: input.spec.resources.limitsMemory,
      },
    },
    securityContext: {
      allowPrivilegeEscalation: false,
      capabilities: { drop: ["ALL"] },
      seccompProfile: { type: "RuntimeDefault" },
    },
  };
  if (input.spec.command)
    container.command = input.spec.command.map((s) => substituteVars(s, slug));
  if (input.spec.args)
    container.args = input.spec.args.map((s) => substituteVars(s, slug));
  if (volumeMounts.length > 0) container.volumeMounts = volumeMounts;
  if (input.spec.readinessProbe)
    container.readinessProbe = renderProbe(input.spec.readinessProbe);
  if (input.spec.livenessProbe)
    container.livenessProbe = renderProbe(input.spec.livenessProbe);
  return container;
}

// The only placeholder we substitute today. Resolves to the K8s Service
// name (= the instance slug), so a template can reference itself for
// the broker's --advertise-* address without hardcoding any specific slug.
function substituteVars(s: string, slug: string): string {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: stackberth template-spec placeholder, not a JS template literal
  return s.replaceAll("${instance.serviceName}", slug);
}

function renderProbe(probe: TemplateProbe): V1Probe {
  const out: V1Probe = {};
  if (probe.action.kind === "exec")
    out.exec = { command: probe.action.command };
  if (probe.action.kind === "httpGet")
    out.httpGet = { path: probe.action.path, port: probe.action.port };
  if (probe.action.kind === "tcpSocket")
    out.tcpSocket = { port: probe.action.port };
  if (probe.initialDelaySeconds !== undefined)
    out.initialDelaySeconds = probe.initialDelaySeconds;
  if (probe.periodSeconds !== undefined)
    out.periodSeconds = probe.periodSeconds;
  if (probe.timeoutSeconds !== undefined)
    out.timeoutSeconds = probe.timeoutSeconds;
  if (probe.failureThreshold !== undefined)
    out.failureThreshold = probe.failureThreshold;
  if (probe.successThreshold !== undefined)
    out.successThreshold = probe.successThreshold;
  return out;
}

function renderContainerPort(port: TemplatePort) {
  return {
    name: port.name,
    containerPort: port.containerPort,
    protocol: port.protocol,
  };
}

function renderServicePort(port: TemplatePort): V1ServicePort {
  return {
    name: port.name,
    port: port.containerPort,
    targetPort: port.containerPort,
    protocol: port.protocol,
  };
}

function renderEnvVar(env: TemplateEnv, slug: string): V1EnvVar {
  if (env.value.from === "literal") {
    return { name: env.name, value: substituteVars(env.value.value, slug) };
  }
  return {
    name: env.name,
    valueFrom: {
      secretKeyRef: {
        name: templateAuthSecretName(slug),
        key: env.value.secretKey,
      },
    },
  };
}
