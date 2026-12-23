"use client";

import {
  type CreateManagedServiceInput,
  createManagedServiceInputSchema,
  MANAGED_SERVICE_KIND,
  type ManagedServiceKind,
  NETWORK_SCOPES,
  type ProviderCredential,
} from "@aliturki/stackberth-common/schemas";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ProjectSelect } from "@/features/projects";
import { createManagedService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { useZodForm } from "@/lib/forms/use-zod-form";
import { RESOURCE_KIND_META, RESOURCE_KIND_ORDER } from "@/lib/resource-kinds";
import { ResourceInjectionSection } from "./resource-injection-section";
import {
  ObjectStorageFields,
  PostgresFields,
  RedisFields,
} from "./resource-kind-fields";

function defaultSpec(
  kind: ManagedServiceKind,
): CreateManagedServiceInput["spec"] {
  if (kind === MANAGED_SERVICE_KIND.POSTGRES) {
    return {
      kind: MANAGED_SERVICE_KIND.POSTGRES,
      postgresVersion: 16,
      instances: 1,
      storageSize: "10Gi",
      resources: {
        requestsCpu: "250m",
        limitsMemory: "1Gi",
      },
      extensions: ["pg_stat_statements"],
      parameters: {},
      backupRetention: "30d",
      superuserAccess: false,
      lastRotatedAt: null,
    };
  }
  if (kind === MANAGED_SERVICE_KIND.REDIS) {
    return {
      kind: MANAGED_SERVICE_KIND.REDIS,
      valkeyVersion: "8",
      storageSize: "1Gi",
      backupSchedule: "0 */6 * * *",
      backupRetention: "7d",
    };
  }
  return { kind: MANAGED_SERVICE_KIND.OBJECT_STORE };
}

export function CreateResourceForm({
  projectId,
  projectSlug,
  cloudflareCredentials,
  initialKind,
  standalone = false,
}: {
  // Project the resource lands in. Empty when standalone: a hidden project is
  // created on submit so the database is a first-class top-level service.
  projectId: string;
  projectSlug: string;
  cloudflareCredentials: ProviderCredential[];
  // When the caller already picked a kind (via the +Add picker), we skip
  // the in-form kind selector and lock to this kind.
  initialKind?: ManagedServiceKind;
  // Top-level "New database" flow (no owning app): create a hidden project
  // first, then the managed service, and land on /databases/<id>.
  standalone?: boolean;
}) {
  const router = useRouter();
  const startKind = initialKind ?? MANAGED_SERVICE_KIND.POSTGRES;
  const [kind, setKind] = useState<ManagedServiceKind>(startKind);
  const lockKind = initialKind !== undefined;
  // Standalone flow only: null = server auto-creates a fresh project; an id =
  // land the database in that existing project (shares its namespace).
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );

  const form = useZodForm(createManagedServiceInputSchema, {
    defaultValues: {
      projectId,
      slug: "",
      networkScope: NETWORK_SCOPES.PROJECT,
      spec: defaultSpec(startKind),
      // Standalone databases start unattached (their hidden project has no
      // services); "all" over an empty project injects into nothing and keeps
      // the attach-policy refine satisfied. Attaching to apps is a follow-up.
      attachToAllServices: true,
      attachServiceIds: [],
    },
  });

  function handleKindChange(next: ManagedServiceKind) {
    setKind(next);
    form.setValue("spec", defaultSpec(next), { shouldValidate: true });
  }

  // Scoped mode always lands in the passed project. Standalone sends the chosen
  // existing project, or omits projectId so the server auto-creates a fresh
  // 1:1 project (the database becomes a first-class top-level service).
  function resolveProjectId(
    values: CreateManagedServiceInput,
  ): string | undefined {
    if (!standalone) return values.projectId;
    return selectedProjectId ?? undefined;
  }

  async function onSubmit(values: CreateManagedServiceInput) {
    const res = await createManagedService({
      ...values,
      projectId: resolveProjectId(values),
    });
    if (res.error) {
      form.setError("root", { message: extractApiError(res.error) });
      return;
    }
    toast.success(`${RESOURCE_KIND_META[kind].label} created`);

    if (standalone) {
      if (res.data && "id" in res.data) {
        router.push(`/databases/${res.data.id}`);
        return;
      }
      router.push("/databases");
      return;
    }
    if (res.data && "slug" in res.data) {
      router.push(`/${projectSlug}?resource=${res.data.slug}`);
      return;
    }
    router.push(`/${projectSlug}`);
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-5"
    >
      {!lockKind && (
        <div className="space-y-2">
          <Label>Kind</Label>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {RESOURCE_KIND_ORDER.map((k) => {
              const meta = RESOURCE_KIND_META[k];
              const Icon = meta.icon;
              const active = kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => handleKindChange(k)}
                  className={`flex flex-col items-start gap-2 rounded-md border p-3 text-left transition-colors ${
                    active
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-foreground/30"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4" />
                    <span className="text-sm font-medium">{meta.label}</span>
                  </div>
                  <span className="text-muted-foreground text-xs">
                    {meta.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <FormField
          type="text"
          label={RESOURCE_KIND_META[kind].identifierLabel}
          required
          placeholder={RESOURCE_KIND_META[kind].slugPlaceholder}
          error={form.formState.errors.slug}
          {...form.register("slug")}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          {RESOURCE_KIND_META[kind].identifierHint}
        </p>
      </div>

      {standalone && (
        <ProjectSelect
          value={selectedProjectId}
          onChange={setSelectedProjectId}
        />
      )}

      {kind === MANAGED_SERVICE_KIND.POSTGRES && <PostgresFields form={form} />}
      {kind === MANAGED_SERVICE_KIND.REDIS && <RedisFields form={form} />}
      {kind === MANAGED_SERVICE_KIND.OBJECT_STORE && (
        <ObjectStorageFields
          form={form}
          cloudflareCredentials={cloudflareCredentials}
        />
      )}

      {!standalone && <ResourceInjectionSection form={form} kind={kind} />}

      <FormError message={form.formState.errors.root?.message} />

      <Button
        type="submit"
        disabled={form.formState.isSubmitting}
        className="self-start"
      >
        {form.formState.isSubmitting
          ? "Creating..."
          : `Create ${RESOURCE_KIND_META[kind].label.toLowerCase()}`}
      </Button>
    </form>
  );
}
