import {
  type OrgId,
  TEMPLATE_ATTACH_TARGET_KIND,
  type TemplateAttachTarget,
  type TemplateSpec,
} from "@aliturki/stackberth-common/schemas";
import {
  encryptValue,
  type ServiceRow,
  serviceEnvVarsRepository,
  type TemplateInstanceRow,
  templateInstancesRepository,
  unwrapOrgDek,
} from "@aliturki/stackberth-db";

export function resolveServiceAttachTargets(
  row: TemplateInstanceRow,
  liveServices: ServiceRow[],
): string[] {
  if (row.attachToAllServices) return liveServices.map((s) => s.id);
  const live = new Set(liveServices.map((s) => s.id));
  const targets = row.attachTargets as TemplateAttachTarget[];
  return targets
    .filter((t) => t.kind === TEMPLATE_ATTACH_TARGET_KIND.SERVICE)
    .map((t) => t.id)
    .filter((id) => live.has(id));
}

export function resolveTemplateInstanceAttachTargets(
  row: TemplateInstanceRow,
): string[] {
  const targets = row.attachTargets as TemplateAttachTarget[];
  return targets
    .filter((t) => t.kind === TEMPLATE_ATTACH_TARGET_KIND.TEMPLATE_INSTANCE)
    .map((t) => t.id);
}

function composeConnectionEnvVars(
  spec: TemplateSpec,
  slug: string,
  resolvedSecrets: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of spec.connectionEnvSchema) {
    out[entry.envKey] = resolveValueFrom(
      entry.valueFrom,
      slug,
      resolvedSecrets,
    );
  }
  return out;
}

// valueFrom syntax: `literal:<value>` or `secret:<key>`. ${instance.serviceName}
// in a literal expands to the K8s Service name (= the instance slug).
function resolveValueFrom(
  valueFrom: string,
  slug: string,
  secrets: Record<string, string>,
): string {
  const colon = valueFrom.indexOf(":");
  if (colon === -1) {
    throw new Error(
      `connectionEnvSchema.valueFrom "${valueFrom}" must be prefixed with literal: or secret:`,
    );
  }
  const prefix = valueFrom.slice(0, colon);
  const rest = valueFrom.slice(colon + 1);
  if (prefix === "literal") {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: stackberth template-spec placeholder, not a JS template literal
    return rest.replaceAll("${instance.serviceName}", slug);
  }
  if (prefix === "secret") {
    const value = secrets[rest];
    if (value === undefined) {
      throw new Error(
        `connectionEnvSchema references secret key "${rest}" but it was not declared in generatedSecrets`,
      );
    }
    return value;
  }
  throw new Error(
    `connectionEnvSchema.valueFrom prefix "${prefix}" is not supported (expected literal: or secret:)`,
  );
}

export async function applyTemplateInstanceEnvVars(
  row: TemplateInstanceRow,
  spec: TemplateSpec,
  resolvedSecrets: Record<string, string>,
  targetServiceIds: string[],
): Promise<void> {
  if (targetServiceIds.length === 0) return;
  const vars = composeConnectionEnvVars(spec, row.slug, resolvedSecrets);
  if (Object.keys(vars).length === 0) return;
  const orgId = row.organizationId as OrgId;
  const dek = await unwrapOrgDek(orgId);
  const entries = Object.entries(vars);
  for (const serviceId of targetServiceIds) {
    const upserts = await Promise.all(
      entries.map(async ([key, value]) => ({
        key,
        valueCt: await encryptValue(dek, value, {
          orgId,
          serviceId,
          environmentId: row.environmentId,
          key,
        }),
        isSecret: true,
        scope: "runtime" as const,
        source: "managed" as const,
      })),
    );
    await serviceEnvVarsRepository.applyBatch({
      serviceId,
      orgId,
      environmentId: row.environmentId,
      upserts,
      deletes: [],
    });
  }
}

// Writes the upstream's resolved connection env into the downstream
// template instance's `injected_env` column. Returns the downstream row
// ids that were actually mutated, so the caller can re-apply only those.
export async function writeInjectedEnvToDownstreams(
  upstream: TemplateInstanceRow,
  spec: TemplateSpec,
  resolvedSecrets: Record<string, string>,
  downstreamIds: string[],
): Promise<string[]> {
  if (downstreamIds.length === 0) return [];
  const vars = composeConnectionEnvVars(spec, upstream.slug, resolvedSecrets);
  if (Object.keys(vars).length === 0) return [];
  const newEntries = Object.entries(vars).map(([name, value]) => ({
    name,
    value,
  }));
  const orgId = upstream.organizationId as OrgId;
  const mutated: string[] = [];
  for (const id of downstreamIds) {
    const downstream = await templateInstancesRepository.getById(id, orgId);
    if (downstream?.projectId !== upstream.projectId) continue;
    const current = downstream.injectedEnv as { name: string; value: string }[];
    const merged = mergeInjectedEnv(current, newEntries);
    if (injectedEnvEqual(current, merged)) continue;
    await templateInstancesRepository.update(id, orgId, {
      injectedEnv: merged,
    });
    mutated.push(id);
  }
  return mutated;
}

// Removes the upstream's connection env keys from each downstream's
// injected_env column. Used on detach + upstream delete.
export async function clearInjectedEnvFromDownstreams(
  upstream: TemplateInstanceRow,
  upstreamSpec: TemplateSpec,
  downstreamIds: string[],
): Promise<string[]> {
  if (downstreamIds.length === 0) return [];
  const keys = new Set(upstreamSpec.connectionEnvSchema.map((e) => e.envKey));
  if (keys.size === 0) return [];
  const orgId = upstream.organizationId as OrgId;
  const mutated: string[] = [];
  for (const id of downstreamIds) {
    const downstream = await templateInstancesRepository.getById(id, orgId);
    if (downstream?.projectId !== upstream.projectId) continue;
    const current = downstream.injectedEnv as { name: string; value: string }[];
    const filtered = current.filter((e) => !keys.has(e.name));
    if (filtered.length === current.length) continue;
    await templateInstancesRepository.update(id, orgId, {
      injectedEnv: filtered,
    });
    mutated.push(id);
  }
  return mutated;
}

function mergeInjectedEnv(
  current: { name: string; value: string }[],
  incoming: { name: string; value: string }[],
): { name: string; value: string }[] {
  const map = new Map(current.map((e) => [e.name, e.value]));
  for (const e of incoming) map.set(e.name, e.value);
  return [...map.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function injectedEnvEqual(
  a: { name: string; value: string }[],
  b: { name: string; value: string }[],
): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort((x, y) => x.name.localeCompare(y.name));
  const sortedB = [...b].sort((x, y) => x.name.localeCompare(y.name));
  return sortedA.every(
    (e, i) => e.name === sortedB[i]?.name && e.value === sortedB[i]?.value,
  );
}

export async function unapplyTemplateInstanceEnvVars(
  row: TemplateInstanceRow,
  spec: TemplateSpec,
  removedServiceIds: string[],
): Promise<void> {
  if (removedServiceIds.length === 0) return;
  const keys = spec.connectionEnvSchema.map((e) => e.envKey);
  if (keys.length === 0) return;
  for (const serviceId of removedServiceIds) {
    await serviceEnvVarsRepository.applyBatch({
      serviceId,
      orgId: row.organizationId as OrgId,
      environmentId: row.environmentId,
      upserts: [],
      deletes: keys,
    });
  }
}
