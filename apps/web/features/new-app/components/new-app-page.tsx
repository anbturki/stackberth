"use client";

import {
  createServiceInputSchema,
  DEPLOY_TRIGGER,
  SERVICE_ENV_VAR_SCOPE,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  createService,
  deployService,
  getProject,
  putServiceEnvVars,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import type {
  DeployConfig,
  GitSource,
  SourceKind,
  SourceSelection,
  UploadedSource,
  WizardStep,
} from "../types";
import { SOURCE_KINDS } from "../types";
import { ConfigureStep } from "./configure-step";
import { SourceStep } from "./source-step";
import { WizardFooter } from "./wizard-footer";
import { WizardHeader } from "./wizard-header";

// Wizard state lives in the query string so source pick, imported repo,
// chosen branch, and the upload configure step all survive reload and
// back/forward. The uploaded archive's detection is the only piece kept
// in memory; a restored upload re-inspects from its key.
const PARAM = {
  source: "source",
  step: "step",
  repo: "repo",
  installation: "installation",
  branch: "branch",
  upload: "upload",
  file: "file",
} as const;

function deriveName(fileName: string): string {
  return fileName.replace(/\.(zip|tar\.gz|tgz)$/i, "");
}

function parseSourceKind(raw: string | null): SourceKind {
  return SOURCE_KINDS.find((k) => k === raw) ?? "folder";
}

export function NewAppPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [upload, setUpload] = useState<UploadedSource | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const sourceKind = parseSourceKind(searchParams.get(PARAM.source));

  const repoFullName = searchParams.get(PARAM.repo);
  const installationId = searchParams.get(PARAM.installation);
  const urlBranch = searchParams.get(PARAM.branch);
  const git: GitSource | null =
    sourceKind === "github" && repoFullName && installationId && urlBranch
      ? {
          installationId,
          repoFullName,
          repoName: repoFullName.split("/").pop() ?? repoFullName,
          defaultBranch: urlBranch,
        }
      : null;

  const urlUploadKey = searchParams.get(PARAM.upload);
  const urlFileName = searchParams.get(PARAM.file);
  function resolveConfigureUpload(): UploadedSource | null {
    if (sourceKind !== "folder") return null;
    if (searchParams.get(PARAM.step) !== "configure") return null;
    if (upload && (!urlUploadKey || upload.key === urlUploadKey)) return upload;
    if (urlUploadKey && urlFileName) {
      return {
        key: urlUploadKey,
        fileName: urlFileName,
        sizeBytes: 0,
        detection: null,
      };
    }
    return null;
  }
  const configureUpload = resolveConfigureUpload();

  const step: WizardStep = git || configureUpload ? "configure" : "source";

  function urlWith(patch: Record<string, string | null>): string {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    return `${pathname}?${params.toString()}`;
  }

  function handleSelect(s: SourceSelection) {
    if (s.upload) setUpload(s.upload);
    if (s.kind !== sourceKind) {
      router.replace(`${pathname}?${PARAM.source}=${s.kind}`, {
        scroll: false,
      });
    }
  }

  function importGit(g: GitSource) {
    const params = new URLSearchParams({
      [PARAM.source]: "github",
      [PARAM.repo]: g.repoFullName,
      [PARAM.installation]: g.installationId,
      [PARAM.branch]: g.defaultBranch,
    });
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function continueUpload() {
    if (!upload) return;
    router.push(
      urlWith({
        [PARAM.source]: "folder",
        [PARAM.step]: "configure",
        [PARAM.upload]: upload.key,
        [PARAM.file]: upload.fileName,
      }),
      { scroll: false },
    );
  }

  function backToSource() {
    router.push(`${pathname}?${PARAM.source}=${sourceKind}`, {
      scroll: false,
    });
  }

  function trackBranch(branch: string) {
    router.replace(urlWith({ [PARAM.branch]: branch }), { scroll: false });
  }

  // The source (uploaded archive or connected git repo) determines the service
  // body; everything downstream (env vars, first build, routing) is shared.
  // projectId is omitted when the user chose "Create new project": the server
  // then auto-creates a fresh 1:1 project from the display name.
  function serviceBody(config: DeployConfig) {
    const common = {
      ...(config.projectId ? { projectId: config.projectId } : {}),
      displayName: config.name,
      builder: config.builder,
      dockerfilePath: config.dockerfilePath,
      buildContext: config.buildContext,
      port: config.port,
      networkScope: config.networkScope,
    };
    if (git) {
      return createServiceInputSchema.parse({
        ...common,
        sourceKind: SOURCE_KIND.GIT,
        repoFullName: git.repoFullName,
        installationId: git.installationId,
        defaultBranch: config.branch ?? git.defaultBranch,
      });
    }
    return createServiceInputSchema.parse({
      ...common,
      sourceKind: SOURCE_KIND.UPLOAD,
      archiveKey: configureUpload?.key,
    });
  }

  // App == deployable Service. The service lands either in the chosen existing
  // project or, when none was picked, a server-auto-created 1:1 project. Create
  // the service, its env vars, then enqueue the first build and land on the
  // service page where it streams.
  async function handleDeploy(config: DeployConfig) {
    if (!git && !configureUpload) {
      toast.error("Pick a source first.");
      return;
    }
    setSubmitting(true);
    try {
      const serviceRes = await createService(serviceBody(config));
      if (serviceRes.error || !serviceRes.data) {
        toast.error(extractApiError(serviceRes.error));
        return;
      }
      const service = serviceRes.data;

      // Resolve the owning project's slug for the redirect. When the user
      // picked an existing project we don't have its slug locally, and when the
      // server auto-created one we never saw it - fetch by the service's id.
      const projectRes = await getProject(service.projectId);
      if (projectRes.error || !projectRes.data) {
        toast.error(extractApiError(projectRes.error));
        return;
      }
      const project = projectRes.data.project;

      if (config.envVars.length > 0) {
        const envRes = await putServiceEnvVars(service.id, {
          upserts: config.envVars.map((e) => ({
            key: e.key.trim(),
            value: e.value,
            isSecret: e.secret,
            scope: SERVICE_ENV_VAR_SCOPE.RUNTIME,
          })),
          deletes: [],
        });
        if (envRes.error) {
          toast.error(
            `App created, but variables failed: ${extractApiError(envRes.error)}`,
          );
        }
      }

      const deployRes = await deployService(service.id, {
        triggeredBy: DEPLOY_TRIGGER.MANUAL,
      });
      if (deployRes.error) {
        toast.error(
          `App created, but the build failed to start: ${extractApiError(deployRes.error)}`,
        );
      } else {
        toast.success("Deploying app");
      }
      // Land on the live deploy view (?build=) when a build was enqueued so
      // progress streams immediately; fall back to the service page.
      const buildId =
        deployRes.data && "id" in deployRes.data ? deployRes.data.id : null;
      const target = `/${project.slug}?service=${service.slug}${buildId ? `&build=${buildId}` : ""}`;
      router.push(target);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-8">
      <WizardHeader step={step} source={sourceKind} />
      <div className="flex flex-col gap-6">
        {step === "source" ? (
          <>
            <SourceStep
              selection={{ kind: sourceKind, upload: upload ?? undefined }}
              onSelect={handleSelect}
              onImportGit={importGit}
            />
            {sourceKind !== "github" ? (
              <WizardFooter canSubmit={!!upload} onPrimary={continueUpload} />
            ) : null}
          </>
        ) : git ? (
          <ConfigureStep
            source={{
              kind: "git",
              installationId: git.installationId,
              repoFullName: git.repoFullName,
              repoName: git.repoName,
              defaultBranch: git.defaultBranch,
            }}
            submitting={submitting}
            onBack={backToSource}
            onBranchChange={trackBranch}
            onDeploy={handleDeploy}
            onToast={(message) => toast(message)}
          />
        ) : configureUpload ? (
          <ConfigureStep
            source={{
              kind: "upload",
              key: configureUpload.key,
              fileName: configureUpload.fileName,
              name: deriveName(configureUpload.fileName),
              detection: configureUpload.detection,
            }}
            submitting={submitting}
            onBack={backToSource}
            onDeploy={handleDeploy}
            onToast={(message) => toast(message)}
          />
        ) : null}
      </div>
    </div>
  );
}
