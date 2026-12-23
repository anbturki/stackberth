import type {
  CreateTemplateInput,
  CreateTemplateVersionInput,
  OrgId,
  UpdateTemplateInput,
  UpdateTemplateVersionInput,
} from "@aliturki/stackberth-common/schemas";
import {
  type TemplateRow,
  type TemplateVersionRow,
  templatesRepository,
  templateVersionsRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { ConflictError, ForbiddenError, NotFoundError } from "../lib/errors";

// Returns the org-owned template at `id`; rejects builtins (orgId NULL)
// and other orgs' templates with 403. Authoring routes use this so org
// admins can only edit what they own.
async function loadOwned(orgId: OrgId, id: string): Promise<TemplateRow> {
  const row = await templatesRepository.getOwnedById(id, orgId);
  if (!row) throw new ForbiddenError("Template");
  return row;
}

export const templateService = {
  async create(
    orgId: OrgId,
    userId: string,
    input: CreateTemplateInput,
  ): Promise<TemplateRow> {
    try {
      return await templatesRepository.create({
        organizationId: orgId,
        slug: input.slug,
        displayName: input.displayName,
        description: input.description,
        category: input.category,
        icon: input.icon,
        visibility: input.visibility,
        createdBy: userId,
      });
    } catch (err) {
      if (isUniqueViolation(err, "template_org_slug_uidx")) {
        throw new ConflictError(
          `Template "${input.slug}" already exists in this organization`,
          "template.slug_taken",
        );
      }
      throw err;
    }
  },

  async list(orgId: OrgId): Promise<TemplateRow[]> {
    return templatesRepository.listVisibleToOrg(orgId);
  },

  async getById(orgId: OrgId, id: string): Promise<TemplateRow> {
    const row = await templatesRepository.getById(id, orgId);
    if (!row) throw new NotFoundError("Template");
    return row;
  },

  async update(
    orgId: OrgId,
    id: string,
    patch: UpdateTemplateInput,
  ): Promise<TemplateRow> {
    await loadOwned(orgId, id);
    const updated = await templatesRepository.update(id, orgId, patch);
    if (!updated) throw new NotFoundError("Template");
    return updated;
  },

  async delete(orgId: OrgId, id: string): Promise<TemplateRow> {
    await loadOwned(orgId, id);
    const deleted = await templatesRepository.softDelete(id, orgId);
    if (!deleted) throw new NotFoundError("Template");
    return deleted;
  },

  async listVersions(
    orgId: OrgId,
    templateId: string,
  ): Promise<TemplateVersionRow[]> {
    await this.getById(orgId, templateId);
    return templateVersionsRepository.listByTemplateId(templateId);
  },

  async createVersion(
    orgId: OrgId,
    templateId: string,
    input: CreateTemplateVersionInput,
  ): Promise<TemplateVersionRow> {
    await loadOwned(orgId, templateId);
    try {
      return await templateVersionsRepository.create({
        templateId,
        version: input.version,
        spec: input.spec,
      });
    } catch (err) {
      if (isUniqueViolation(err, "template_version_template_version_uidx")) {
        throw new ConflictError(
          `Version "${input.version}" already exists for this template`,
          "template_version.duplicate",
        );
      }
      throw err;
    }
  },

  async updateVersion(
    orgId: OrgId,
    templateId: string,
    versionId: string,
    patch: UpdateTemplateVersionInput,
  ): Promise<TemplateVersionRow> {
    await loadOwned(orgId, templateId);
    const version = await templateVersionsRepository.getById(versionId);
    if (!version || version.templateId !== templateId) {
      throw new NotFoundError("Template version");
    }
    if (patch.remove) {
      const removed = await templateVersionsRepository.markRemoved(versionId);
      if (!removed) throw new NotFoundError("Template version");
      return removed;
    }
    if (patch.deprecate) {
      const deprecated =
        await templateVersionsRepository.markDeprecated(versionId);
      if (!deprecated) throw new NotFoundError("Template version");
      return deprecated;
    }
    return version;
  },
};
