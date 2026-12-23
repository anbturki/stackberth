"use client";

import {
  NETWORK_SCOPES,
  type NetworkScope,
  SERVICE_BUILDER,
} from "@aliturki/stackberth-common/schemas";
import { ArrowLeft, Rocket } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EnvVarEntry } from "@/components/add-variables";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProjectSelect } from "@/features/projects";
import {
  useRepoBranches,
  useRepoTree,
} from "@/features/services/hooks/use-github";
import { inspectSourceUpload } from "@/lib/api-client";
import { buildSourceTree } from "../source-tree";
import type {
  ConfigureSource,
  DeployConfig,
  Detection,
  DetectStatus,
} from "../types";
import { AppNameField } from "./app-name-field";
import { BuildConfigFields } from "./build-config-fields";
import { DetectCard } from "./detect-card";
import { DirPicker } from "./dir-picker";
import { EnvVarsSection } from "./env-vars-section";
import { PortsField } from "./ports-field";

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DOCKERFILE_RE = /(^|\/)Dockerfile[^/]*$/i;

type PathPicker = "dockerfile" | "context";

interface Props {
  source: ConfigureSource;
  submitting: boolean;
  onBack: () => void;
  onDeploy: (config: DeployConfig) => void;
  onToast: (message: string) => void;
  // Git only: lets the page mirror the chosen branch into the URL.
  onBranchChange?: (branch: string) => void;
}

type BranchControl = {
  value: string;
  options: string[];
  onChange: (branch: string) => void;
};

// Detection-shaped model from a git repo tree, so a git source reuses the same
// DetectCard + DirPicker pickers an uploaded archive gets. Directories feed the
// build-context picker; every file named Dockerfile* feeds the Dockerfile
// picker. Port isn't inspectable from a tree, so it falls back to the default.
function gitDetectionFromTree(
  tree: { entries: { path: string; type: "tree" | "blob" }[] } | undefined,
): Detection {
  if (!tree) return null;
  const directories = ["."];
  const dockerfiles: string[] = [];
  for (const e of tree.entries) {
    if (e.type === "tree") directories.push(e.path);
    else if (DOCKERFILE_RE.test(e.path)) dockerfiles.push(e.path);
  }
  const hasRoot = dockerfiles.includes("Dockerfile");
  return {
    hasDockerfile: dockerfiles.length > 0,
    dockerfilePath: hasRoot ? "Dockerfile" : (dockerfiles[0] ?? "Dockerfile"),
    buildContext: ".",
    port: 3000,
    dockerfiles,
    directories,
  };
}

// Normalizes both sources to one shape: initial name, a display label, the
// detection driving the pickers, a re-detect action, and (git only) the branch
// selector. All hooks run unconditionally; only the returned value branches.
function useConfigureModel(source: ConfigureSource): {
  initialName: string;
  label: string;
  detection: Detection;
  status: DetectStatus;
  redetect: () => void;
  branch: BranchControl | null;
} {
  const [uploadDetection, setUploadDetection] = useState<Detection>(
    source.kind === "upload" ? source.detection : null,
  );
  const [uploadStatus, setUploadStatus] = useState<DetectStatus>(
    source.kind === "upload" ? (source.detection ? "done" : "loading") : "idle",
  );
  const uploadKey = source.kind === "upload" ? source.key : null;
  const runInspect = useCallback(async () => {
    if (!uploadKey) return;
    setUploadStatus("loading");
    const res = await inspectSourceUpload({ key: uploadKey });
    if (res.error || !res.data) {
      setUploadDetection(null);
      setUploadStatus("error");
      return;
    }
    setUploadDetection(res.data);
    setUploadStatus("done");
  }, [uploadKey]);

  // Upload restored from the URL (reload) carries no detection: inspect the
  // stored archive again from its key.
  const needsInitialInspect =
    source.kind === "upload" && source.detection === null;
  useEffect(() => {
    if (needsInitialInspect) void runInspect();
  }, [needsInitialInspect, runInspect]);

  const isGit = source.kind === "git";
  const installationId = isGit ? source.installationId : null;
  const repoFullName = isGit ? source.repoFullName : null;
  const [branch, setBranch] = useState(isGit ? source.defaultBranch : "");
  const branchesQ = useRepoBranches(installationId, repoFullName);
  const treeQ = useRepoTree(
    installationId,
    repoFullName,
    isGit ? branch : null,
  );
  const gitDetection = useMemo(
    () => gitDetectionFromTree(treeQ.data),
    [treeQ.data],
  );

  if (source.kind === "git") {
    const names = (branchesQ.data ?? []).map((b) => b.name);
    const options = names.includes(source.defaultBranch)
      ? names
      : [source.defaultBranch, ...names];
    return {
      initialName: source.repoName,
      label: source.repoFullName,
      detection: gitDetection,
      status: treeQ.isLoading
        ? "loading"
        : treeQ.data
          ? "done"
          : treeQ.isError
            ? "error"
            : "idle",
      redetect: () => void treeQ.refetch(),
      branch: { value: branch, options, onChange: setBranch },
    };
  }
  return {
    initialName: source.name,
    label: source.fileName,
    detection: uploadDetection,
    status: uploadStatus,
    redetect: () => void runInspect(),
    branch: null,
  };
}

// Configure step: shared by both sources. Owns the build/port/env form seeded
// from the detection (archive inspection for uploads, repo tree for git) and
// emits a DeployConfig on Deploy. Build method is Dockerfile-only today.
export function ConfigureStep({
  source,
  submitting,
  onBack,
  onDeploy,
  onToast,
  onBranchChange,
}: Props) {
  const model = useConfigureModel(source);
  const [name, setName] = useState(model.initialName);
  const [dockerfilePath, setDockerfilePath] = useState(
    model.detection?.dockerfilePath ?? "Dockerfile",
  );
  const [buildContext, setBuildContext] = useState(
    model.detection?.buildContext ?? ".",
  );
  const [port, setPort] = useState(model.detection?.port ?? 3000);
  const [networkScope, setNetworkScope] = useState<NetworkScope>(
    NETWORK_SCOPES.PUBLIC,
  );
  const [envVars, setEnvVars] = useState<EnvVarEntry[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [picker, setPicker] = useState<PathPicker | null>(null);

  // Re-seed the build fields whenever a fresh detection arrives: an upload
  // re-detect, or a git tree/branch load. Stable within a branch (useRepoTree
  // is cached), so it doesn't clobber edits between re-detects.
  const detection = model.detection;
  useEffect(() => {
    if (!detection) return;
    setDockerfilePath(detection.dockerfilePath);
    setBuildContext(detection.buildContext);
    setPort(detection.port);
  }, [detection]);

  const tree = useMemo(
    () =>
      buildSourceTree(
        detection?.directories ?? ["."],
        detection?.dockerfiles ?? [],
      ),
    [detection],
  );

  const rootLabel =
    source.kind === "git"
      ? source.repoName
      : source.fileName.replace(/\.(zip|tar\.gz|tgz)$/i, "");

  const namedEnv = envVars.filter((e) => e.key.trim().length > 0);
  const envValid = namedEnv.every((e) => ENV_KEY_RE.test(e.key.trim()));
  const portValid = port >= 1 && port <= 65535;
  const canDeploy =
    model.status !== "loading" &&
    name.trim().length > 0 &&
    dockerfilePath.trim().length > 0 &&
    portValid &&
    envValid;

  return (
    <div className="flex flex-col gap-5">
      <DetectCard
        fileName={model.label}
        detection={detection}
        status={model.status}
        onRedetect={() => {
          onToast("Re-inspecting source...");
          model.redetect();
        }}
      />
      {model.branch ? (
        <div className="flex items-center gap-2">
          <Label htmlFor="git-branch" className="text-[12px]">
            Branch
          </Label>
          <Select
            value={model.branch.value}
            onValueChange={(b) => {
              model.branch?.onChange(b);
              onBranchChange?.(b);
            }}
          >
            <SelectTrigger id="git-branch" size="sm" className="w-[240px]">
              <SelectValue placeholder="Select branch" />
            </SelectTrigger>
            <SelectContent>
              {model.branch.options.map((b) => (
                <SelectItem key={b} value={b}>
                  {b}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <AppNameField value={name} onChange={setName} />
      <ProjectSelect value={projectId} onChange={setProjectId} />
      <BuildConfigFields
        dockerfilePath={dockerfilePath}
        buildContext={buildContext}
        onEditDockerfile={() => setPicker("dockerfile")}
        onEditContext={() => setPicker("context")}
      />
      <PortsField
        port={port}
        networkScope={networkScope}
        onChange={(patch) => {
          if (patch.port !== undefined) setPort(patch.port);
          if (patch.networkScope !== undefined)
            setNetworkScope(patch.networkScope);
        }}
      />
      <EnvVarsSection
        entries={envVars}
        onChange={setEnvVars}
        onToast={onToast}
      />

      <footer className="flex items-center justify-between border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBack}
          disabled={submitting}
        >
          <ArrowLeft className="mr-1 size-3.5" />
          Back
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() =>
            onDeploy({
              name: name.trim(),
              builder: SERVICE_BUILDER.DOCKERFILE,
              dockerfilePath: dockerfilePath.trim(),
              buildContext: buildContext.trim(),
              port,
              networkScope,
              envVars: namedEnv,
              branch: model.branch?.value,
              projectId,
            })
          }
          disabled={!canDeploy || submitting}
        >
          <Rocket className="mr-1 size-3.5" />
          {submitting ? "Deploying..." : "Deploy"}
        </Button>
      </footer>

      {picker ? (
        <DirPicker
          title={picker === "dockerfile" ? "Dockerfile path" : "Build context"}
          description={
            picker === "dockerfile"
              ? "Select your Dockerfile, or the directory that holds it. We build from there."
              : "Select the directory passed to the build. For monorepos, point it at the app you want to deploy."
          }
          sourceLabel={rootLabel}
          value={picker === "dockerfile" ? dockerfilePath : buildContext}
          tree={tree}
          dirsOnly={picker === "context"}
          onCancel={() => setPicker(null)}
          onPick={({ path, dir }) => {
            if (picker === "dockerfile") {
              setDockerfilePath(
                dir
                  ? path === "."
                    ? "Dockerfile"
                    : `${path}/Dockerfile`
                  : path,
              );
            } else {
              setBuildContext(path);
            }
            setPicker(null);
          }}
        />
      ) : null}
    </div>
  );
}
