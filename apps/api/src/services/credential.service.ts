// Provider-credential business logic. Thin today (just wraps the repo);
// gives the route layer a stable API and a single place to add audit /
// adapter-side verification later.

import type {
  CreateCredentialInput,
  OrgId,
} from "@aliturki/stackberth-common/schemas";
import { providerCredentialRepository } from "@aliturki/stackberth-db";

export const credentialService = {
  create(orgId: OrgId, input: CreateCredentialInput) {
    return providerCredentialRepository.create({
      orgId,
      kind: input.kind,
      label: input.label,
      account: input.account,
      authMethod: input.authMethod,
      payload: input.payload,
    });
  },

  list(orgId: OrgId) {
    return providerCredentialRepository.listByOrg(orgId);
  },

  remove(orgId: OrgId, id: string) {
    return providerCredentialRepository.deleteById(id, orgId);
  },
};
