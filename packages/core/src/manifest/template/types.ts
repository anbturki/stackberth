import type { TemplateSpec } from "@aliturki/stackberth-common/schemas";

export type TemplateSynthesisInput = {
  instance: {
    id: string;
    slug: string;
    namespace: string;
  };
  organization: {
    id: string;
    slug: string;
  };
  project: {
    slug: string;
  };
  spec: TemplateSpec;
  resolvedSecrets: Record<string, string>;
  injectedEnv: { name: string; value: string }[];
};

export const TEMPLATE_DATA_VOLUME = "data";
export const TEMPLATE_AUTH_SECRET_SUFFIX = "-auth";

export function templateAuthSecretName(slug: string): string {
  return `${slug}${TEMPLATE_AUTH_SECRET_SUFFIX}`;
}
