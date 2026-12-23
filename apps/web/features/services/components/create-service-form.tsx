"use client";

import {
  type CreateServiceInput,
  createServiceInputSchema,
  DEPLOY_TRIGGER,
  MAX_CREATE_SERVICE_ENV_VARS,
  NETWORK_SCOPES,
  SERVICE_BUILDER,
  SERVICE_ENV_VAR_SCOPE,
  SERVICE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { FormError } from "@/components/forms/form-error";
import { FormField } from "@/components/forms/form-field";
import { FormSelect } from "@/components/forms/form-select";
import {
  KeyValueEditor,
  type KeyValueEntry,
} from "@/components/key-value-editor";
import { RepoTreePicker } from "@/components/repo-tree-picker";
import { Button } from "@/components/ui/button";
import { createService, deployService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { useZodForm } from "@/lib/forms/use-zod-form";
import {
  useDockerfileProbe,
  useInstallationRepos,
  useRepoBranches,
} from "../hooks/use-github";
import { useGithubInstall } from "../hooks/use-github-install";
import { NETWORK_SCOPE_OPTIONS } from "../labels";
import { ConnectGithubGate } from "./connect-github-gate";
import {
  type DockerfileStatus,
  DockerfileStatusBadge,
} from "./dockerfile-status-badge";

function deriveDockerfileStatus(params: {
  hasRepoSelection: boolean;
  isChecking: boolean;
  probe: { exists: boolean } | undefined;
}): DockerfileStatus {
  if (!params.hasRepoSelection) return "unknown";
  if (params.isChecking) return "checking";
  if (!params.probe) return "unknown";
  return params.probe.exists ? "found" : "missing";
}

export function CreateServiceForm({
  projectId,
  projectSlug,
  installationId,
  installationAccount,
}: {
  projectId: string;
  projectSlug: string;
  installationId: string | null;
  installationAccount: string | null;
}) {
  const router = useRouter();
  const redirectPath = `/${projectSlug}?new=service`;
  const githubInstall = useGithubInstall(redirectPath);

  const form = useZodForm(createServiceInputSchema, {
    defaultValues: {
      projectId,
      displayName: "",
      kind: SERVICE_KIND.WEB,
      repoFullName: null,
      installationId,
      defaultBranch: "main",
      builder: SERVICE_BUILDER.DOCKERFILE,
      dockerfilePath: "Dockerfile",
      buildContext: ".",
      port: 3000,
      networkScope: NETWORK_SCOPES.PUBLIC,
    },
  });

  const selectedRepoFullName = form.watch("repoFullName") ?? null;
  const selectedBranch = form.watch("defaultBranch") ?? null;
  const dockerfilePath = (form.watch("dockerfilePath") ?? "").trim();

  const reposQuery = useInstallationRepos(installationId);
  const repos = reposQuery.data ?? [];
  const reposError = reposQuery.error?.message ?? null;
  const reposLoading = reposQuery.isFetching;

  const branchesQuery = useRepoBranches(installationId, selectedRepoFullName);
  const branches = branchesQuery.data ?? [];
  const branchesLoading = branchesQuery.isFetching;
  useEffect(() => {
    if (branchesQuery.error) {
      toast.error(`branches: ${branchesQuery.error.message}`);
    }
  }, [branchesQuery.error]);

  const probeQuery = useDockerfileProbe({
    installationId,
    ownerRepo: selectedRepoFullName,
    ref: selectedBranch,
    path: dockerfilePath || "Dockerfile",
  });
  const detectedPort = probeQuery.data?.port ?? null;
  // Pre-fill the port from the Dockerfile's EXPOSE once detection lands, and
  // again when a different Dockerfile is picked. Tracked by ref so a re-render
  // with the same detected value never clobbers a manual override.
  const appliedPortRef = useRef<number | null>(null);
  useEffect(() => {
    if (detectedPort === null || appliedPortRef.current === detectedPort) {
      return;
    }
    appliedPortRef.current = detectedPort;
    form.setValue("port", detectedPort, { shouldValidate: true });
  }, [detectedPort, form]);

  const [envEntries, setEnvEntries] = useState<KeyValueEntry[]>([]);

  const dockerfileStatus = deriveDockerfileStatus({
    hasRepoSelection: Boolean(
      installationId && selectedRepoFullName && selectedBranch,
    ),
    isChecking: probeQuery.isFetching,
    probe: probeQuery.data,
  });

  function handleRepoChange(fullName: string) {
    const repo = repos.find((r) => r.fullName === fullName);
    if (!repo) return;
    form.setValue("repoFullName", fullName, { shouldValidate: true });
    // installationId stays at the cuid2 from the prop - repo.id is the
    // GitHub repo id, not an installation id.
    form.setValue("defaultBranch", repo.defaultBranch, {
      shouldValidate: true,
    });
    if (!form.getValues("displayName")) {
      form.setValue("displayName", repo.name);
    }
  }

  async function onSubmit(values: CreateServiceInput) {
    const envVars = envEntries
      .filter((e) => e.key.trim())
      .map((e) => ({
        key: e.key.trim(),
        value: e.value,
        isSecret: true,
        scope: SERVICE_ENV_VAR_SCOPE.RUNTIME,
      }));
    const res = await createService({
      ...values,
      envVars: envVars.length > 0 ? envVars : undefined,
    });
    if (res.error) {
      form.setError("root", { message: extractApiError(res.error) });
      return;
    }
    toast.success("service created");
    if (res.data && "id" in res.data && "slug" in res.data) {
      const newId = res.data.id;
      const serviceHref = `/${projectSlug}?service=${res.data.slug as string}`;
      // First-deploy convenience: kick off the initial build when the
      // service has a repo attached. Best-effort - failure surfaces as a
      // toast and the user can retry from the header.
      if (values.repoFullName && values.installationId) {
        const deployRes = await deployService(newId, {
          triggeredBy: DEPLOY_TRIGGER.MANUAL,
        });
        if (deployRes.error) {
          toast.error(
            `Auto-deploy failed: ${extractApiError(deployRes.error)}`,
          );
          router.push(serviceHref);
          return;
        }
        toast.success("Initial build queued");
        if (deployRes.data && "id" in deployRes.data) {
          router.push(`${serviceHref}&build=${deployRes.data.id}`);
          return;
        }
      }
      router.push(serviceHref);
    }
  }

  if (!installationId) {
    return <ConnectGithubGate redirectPath={redirectPath} />;
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-5"
    >
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Connected to <span className="font-mono">{installationAccount}</span>
        </span>
        <button
          type="button"
          onClick={githubInstall.start}
          disabled={githubInstall.connecting}
          className="underline underline-offset-2 hover:text-foreground disabled:opacity-50"
        >
          {githubInstall.connecting
            ? "Redirecting..."
            : "Connect another account"}
        </button>
      </div>

      <Controller
        control={form.control}
        name="repoFullName"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Repository"
            required
            error={fieldState.error}
            value={field.value ?? ""}
            onValueChange={handleRepoChange}
            placeholder={
              reposLoading ? "loading..." : (reposError ?? "Pick a repo")
            }
            options={repos.map((r) => ({
              value: r.fullName,
              label: r.fullName,
            }))}
          />
        )}
      />

      <Controller
        control={form.control}
        name="defaultBranch"
        render={({ field, fieldState }) => (
          <FormSelect
            label="Default branch"
            required
            error={fieldState.error}
            value={field.value}
            onValueChange={(v) => field.onChange(v)}
            placeholder={branchesLoading ? "loading..." : "Pick a branch"}
            options={branches.map((b) => ({ value: b.name, label: b.name }))}
          />
        )}
      />

      <DockerfileStatusBadge status={dockerfileStatus} path={dockerfilePath} />

      <FormField
        type="text"
        label="Display name"
        required
        placeholder="API service"
        error={form.formState.errors.displayName}
        {...form.register("displayName")}
      />
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FormField
            type="text"
            label="Dockerfile path"
            required
            error={form.formState.errors.dockerfilePath}
            {...form.register("dockerfilePath")}
          />
        </div>
        <RepoTreePicker
          installationId={installationId}
          ownerRepo={selectedRepoFullName}
          ref={selectedBranch}
          value={dockerfilePath}
          onChange={(p) =>
            form.setValue("dockerfilePath", p, { shouldValidate: true })
          }
          mode="file"
          filenameMatch={(n) => /dockerfile/i.test(n)}
          title="Dockerfile"
          description="Pick the Dockerfile to build. Only files matching 'Dockerfile' are selectable."
        />
      </div>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FormField
            type="text"
            label="Build context"
            required
            error={form.formState.errors.buildContext}
            {...form.register("buildContext")}
          />
        </div>
        <RepoTreePicker
          installationId={installationId}
          ownerRepo={selectedRepoFullName}
          ref={selectedBranch}
          value={form.watch("buildContext") ?? "."}
          onChange={(p) =>
            form.setValue("buildContext", p, { shouldValidate: true })
          }
          mode="directory"
          title="Build context"
          description="Pick the directory the build runs from. Defaults to the repo root."
        />
      </div>
      <FormField
        type="number"
        label="Port"
        required
        error={form.formState.errors.port}
        {...form.register("port", { valueAsNumber: true })}
      />

      <div className="flex flex-col gap-2">
        <Controller
          control={form.control}
          name="networkScope"
          render={({ field, fieldState }) => (
            <FormSelect
              label="Network scope"
              required
              error={fieldState.error}
              value={field.value}
              onValueChange={(v) => field.onChange(v)}
              options={NETWORK_SCOPE_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
            />
          )}
        />
        <p className="text-xs text-muted-foreground">
          Public services get a hostname on your app domain. Project and
          workspace scopes are not exposed publicly. Changing it later takes
          effect on the next deploy.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Environment variables</span>
        <KeyValueEditor
          entries={envEntries}
          onChange={setEnvEntries}
          keyPlaceholder="KEY"
          valuePlaceholder="value"
          addLabel="Add variable"
          maxEntries={MAX_CREATE_SERVICE_ENV_VARS}
        />
        <p className="text-xs text-muted-foreground">
          Set before the first deploy. Treated as secrets - you can edit,
          reveal, or add more later from the app's Variables tab.
        </p>
      </div>

      <FormError message={form.formState.errors.root?.message} />

      <Button
        type="submit"
        disabled={form.formState.isSubmitting}
        className="self-start"
      >
        {form.formState.isSubmitting ? "Creating..." : "Create service"}
      </Button>
    </form>
  );
}
