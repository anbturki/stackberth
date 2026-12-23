import {
  type CreateTemplateInstanceInput,
  type OrgId,
  TEMPLATE_INSTANCE_STATUS,
  type TemplateSpec,
  templateSpecSchema,
  type UpdateTemplateInstanceInput,
  type UpgradeTemplateInstanceInput,
} from "@aliturki/stackberth-common/schemas";
import { generateStrongPassword } from "@aliturki/stackberth-common/utils/password";
import { k8s } from "@aliturki/stackberth-core/clients";
import { template as templateManifest } from "@aliturki/stackberth-core/manifest";
import {
  type EnvironmentRow,
  environmentsRepository,
  organizationsRepository,
  projectsRepository,
  servicesRepository,
  type TemplateInstanceRow,
  templateInstancesRepository,
  templatesRepository,
  templateVersionsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { ConflictError, errorMessage, NotFoundError } from "../lib/errors";
import {
  resolveEnvironmentInProject,
  resolveProductionEnvironmentForProject,
} from "../lib/service-environment";
import { resolveDeployTarget } from "./deploy-target";
import {
  applyTemplateInstanceEnvVars,
  clearInjectedEnvFromDownstreams,
  resolveServiceAttachTargets,
  resolveTemplateInstanceAttachTargets,
  unapplyTemplateInstanceEnvVars,
  writeInjectedEnvToDownstreams,
} from "./template-instance-env-injector.service";

async function resolveEnvironment(
  projectId: string,
  environmentId: string | undefined,
): Promise<EnvironmentRow> {
  if (environmentId) {
    return resolveEnvironmentInProject(environmentId, projectId);
  }
  return resolveProductionEnvironmentForProject(projectId);
}

function mergeOverrides(
  baseSpec: TemplateSpec,
  overrides: Record<string, unknown>,
): TemplateSpec {
  return templateSpecSchema.parse({ ...baseSpec, ...overrides });
}

function resolveSecrets(spec: TemplateSpec): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of spec.generatedSecrets) {
    if (decl.strategy === "strongPassword") {
      out[decl.key] = generateStrongPassword();
    }
  }
  return out;
}

type DeleteRef = {
  apiVersion: string;
  kind: string;
  name: string;
  namespace: string;
};

function deletionRefs(
  slug: string,
  namespace: string,
  spec: TemplateSpec,
): DeleteRef[] {
  const refs: DeleteRef[] = [];
  if (spec.ports.length > 0) {
    refs.push({ apiVersion: "v1", kind: "Service", name: slug, namespace });
  }
  refs.push({
    apiVersion: "apps/v1",
    kind: spec.storage ? "StatefulSet" : "Deployment",
    name: slug,
    namespace,
  });
  if (spec.generatedSecrets.length > 0) {
    refs.push({
      apiVersion: "v1",
      kind: "Secret",
      name: templateManifest.templateAuthSecretName(slug),
      namespace,
    });
  }
  return refs;
}

export const templateInstanceService = {
  async create(
    orgId: OrgId,
    input: CreateTemplateInstanceInput,
  ): Promise<TemplateInstanceRow> {
    const org = await organizationsRepository.getById(orgId);
    if (!org) throw new NotFoundError("Organization");

    const project = await projectsRepository.getById(input.projectId, orgId);
    if (!project) throw new NotFoundError("Project");

    const version = await templateVersionsRepository.getById(
      input.templateVersionId,
    );
    if (!version) throw new NotFoundError("Template version");
    if (version.removedAt) {
      throw new ConflictError(
        `Template version ${version.version} has been removed and cannot be installed`,
        "template_version.removed",
      );
    }

    const tmpl = await templatesRepository.getById(version.templateId, orgId);
    if (!tmpl) throw new NotFoundError("Template");

    const environment = await resolveEnvironment(
      input.projectId,
      input.environmentId,
    );

    const baseSpec = version.spec as TemplateSpec;
    const finalSpec = mergeOverrides(baseSpec, input.overrides);
    const resolvedSecrets = resolveSecrets(finalSpec);

    let row: TemplateInstanceRow;
    try {
      row = await templateInstancesRepository.create({
        organizationId: orgId,
        projectId: input.projectId,
        environmentId: environment.id,
        templateId: tmpl.id,
        templateVersionId: version.id,
        slug: input.slug,
        displayName: input.displayName ?? input.slug,
        overrides: input.overrides,
        attachToAllServices: input.attachToAllServices,
        attachTargets: input.attachTargets,
      });
    } catch (err) {
      if (isUniqueViolation(err, "template_instance_project_env_slug_uidx")) {
        throw new ConflictError(
          `Template instance "${input.slug}" already exists in this project/environment`,
          "template_instance.slug_taken",
        );
      }
      throw err;
    }

    const target = await resolveDeployTarget({
      orgId,
      project,
      env: environment,
    });
    const namespace = target.namespace;
    const injectedEnv = row.injectedEnv as { name: string; value: string }[];
    const objects = templateManifest.synthesizeTemplateInstance({
      instance: { id: row.id, slug: row.slug, namespace },
      organization: { id: org.id, slug: org.slug },
      project: { slug: project.slug },
      spec: finalSpec,
      resolvedSecrets,
      injectedEnv,
    });

    void applyAsync({
      row,
      client: target.client,
      ensureScaffold: target.ensureScaffold,
      objects,
      spec: finalSpec,
      resolvedSecrets,
      orgId,
    });
    return row;
  },

  async getById(orgId: OrgId, id: string): Promise<TemplateInstanceRow> {
    const row = await templateInstancesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Template instance");
    return row;
  },

  async listByProject(
    orgId: OrgId,
    projectId: string,
  ): Promise<TemplateInstanceRow[]> {
    const project = await projectsRepository.getById(projectId, orgId);
    if (!project) throw new NotFoundError("Project");
    return templateInstancesRepository.listByProject(projectId, orgId);
  },

  async update(
    orgId: OrgId,
    id: string,
    patch: UpdateTemplateInstanceInput,
  ): Promise<TemplateInstanceRow> {
    const existing = await templateInstancesRepository.getById(id, orgId);
    if (!existing) throw new NotFoundError("Template instance");

    const updated = await templateInstancesRepository.update(id, orgId, {
      displayName: patch.displayName ?? existing.displayName,
      overrides: patch.overrides ?? existing.overrides,
      attachToAllServices:
        patch.attachToAllServices ?? existing.attachToAllServices,
      attachTargets: patch.attachTargets ?? existing.attachTargets,
    });
    if (!updated) throw new NotFoundError("Template instance");

    void reapplyFromRowId(updated.id);
    return updated;
  },

  async upgrade(
    orgId: OrgId,
    id: string,
    input: UpgradeTemplateInstanceInput,
  ): Promise<TemplateInstanceRow> {
    const existing = await templateInstancesRepository.getById(id, orgId);
    if (!existing) throw new NotFoundError("Template instance");

    const version = await templateVersionsRepository.getById(
      input.templateVersionId,
    );
    if (!version) throw new NotFoundError("Template version");
    if (version.templateId !== existing.templateId) {
      throw new ConflictError(
        "Upgrade target must belong to the same template",
        "template_instance.upgrade_template_mismatch",
      );
    }
    if (version.removedAt) {
      throw new ConflictError(
        `Template version ${version.version} has been removed and cannot be installed`,
        "template_version.removed",
      );
    }

    const updated = await templateInstancesRepository.update(id, orgId, {
      templateVersionId: version.id,
    });
    if (!updated) throw new NotFoundError("Template instance");

    void reapplyFromRowId(updated.id);
    return updated;
  },

  async delete(orgId: OrgId, id: string): Promise<TemplateInstanceRow> {
    const row = await templateInstancesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Template instance");

    const project = await projectsRepository.getById(row.projectId, orgId);
    if (!project) throw new NotFoundError("Project");

    const envs = await environmentsRepository.listByProject(row.projectId);
    const env = envs.find((e) => e.id === row.environmentId);
    if (!env) throw new NotFoundError("Environment");

    const version = await templateVersionsRepository.getById(
      row.templateVersionId,
    );
    if (!version) throw new NotFoundError("Template version");
    const spec = version.spec as TemplateSpec;

    const projectServices = await servicesRepository.listByProject(
      row.projectId,
      orgId,
    );
    const serviceTargets = resolveServiceAttachTargets(row, projectServices);
    await unapplyTemplateInstanceEnvVars(row, spec, serviceTargets);

    const downstreamIds = resolveTemplateInstanceAttachTargets(row);
    const mutated = await clearInjectedEnvFromDownstreams(
      row,
      spec,
      downstreamIds,
    );
    for (const id of mutated) {
      void reapplyFromRowId(id);
    }

    const target = await resolveDeployTarget({ orgId, project, env });
    for (const ref of deletionRefs(row.slug, target.namespace, spec)) {
      await k8s.deleteObject(target.client, ref);
    }

    const deleted = await templateInstancesRepository.softDelete(id, orgId);
    if (!deleted) throw new NotFoundError("Template instance");
    return deleted;
  },
};

type ApplyAsyncInput = {
  row: TemplateInstanceRow;
  client: k8s.K8sClient;
  ensureScaffold: () => Promise<void>;
  objects: k8s.KubernetesObject[];
  spec: TemplateSpec;
  resolvedSecrets: Record<string, string>;
  orgId: OrgId;
};

async function applyAsync(input: ApplyAsyncInput): Promise<void> {
  const { row, client, ensureScaffold, objects, spec, resolvedSecrets, orgId } =
    input;
  try {
    await templateInstancesRepository.updateStatus(row.id, {
      status: TEMPLATE_INSTANCE_STATUS.APPLYING,
      statusMessage: null,
    });

    await ensureScaffold();
    for (const obj of objects) {
      await k8s.apply(client, obj);
    }

    const projectServices = await servicesRepository.listByProject(
      row.projectId,
      orgId,
    );
    const serviceTargets = resolveServiceAttachTargets(row, projectServices);
    await applyTemplateInstanceEnvVars(
      row,
      spec,
      resolvedSecrets,
      serviceTargets,
    );

    const downstreamIds = resolveTemplateInstanceAttachTargets(row);
    const mutated = await writeInjectedEnvToDownstreams(
      row,
      spec,
      resolvedSecrets,
      downstreamIds,
    );
    for (const id of mutated) {
      void reapplyFromRowId(id);
    }
  } catch (err) {
    const reason = errorMessage(err);
    await templateInstancesRepository.updateStatus(row.id, {
      status: TEMPLATE_INSTANCE_STATUS.FAILED,
      statusMessage: `apply failed: ${reason}`,
    });
  }
}

// Re-applies from current row state. Secrets are NOT regenerated; the
// in-cluster Secret carries the original values.
async function reapplyFromRowId(id: string): Promise<void> {
  const row = await templateInstancesRepository.findAnyById(id);
  if (!row) return;
  const orgId = row.organizationId as OrgId;
  const project = await projectsRepository.getById(row.projectId, orgId);
  if (!project) return;
  const envs = await environmentsRepository.listByProject(row.projectId);
  const env = envs.find((e) => e.id === row.environmentId);
  if (!env) return;
  const version = await templateVersionsRepository.getById(
    row.templateVersionId,
  );
  if (!version) return;
  const org = await organizationsRepository.getById(orgId);
  if (!org) return;
  const spec = version.spec as TemplateSpec;
  try {
    const target = await resolveDeployTarget({ orgId, project, env });
    const namespace = target.namespace;
    const objects = templateManifest.synthesizeTemplateInstance({
      instance: { id: row.id, slug: row.slug, namespace },
      organization: { id: org.id, slug: org.slug },
      project: { slug: project.slug },
      spec,
      resolvedSecrets: {},
      injectedEnv: row.injectedEnv as { name: string; value: string }[],
    });
    for (const obj of objects) {
      await k8s.apply(target.client, obj);
    }
  } catch (err) {
    const reason = errorMessage(err);
    await templateInstancesRepository.updateStatus(row.id, {
      status: TEMPLATE_INSTANCE_STATUS.FAILED,
      statusMessage: `reapply failed: ${reason}`,
    });
  }
}
