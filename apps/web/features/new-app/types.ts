import type {
  NetworkScope,
  ServiceBuilder,
  SourceInspectResult,
} from "@aliturki/stackberth-common/schemas";
import type { EnvVarEntry } from "@/components/add-variables";

export type WizardStep = "source" | "configure";

export const SOURCE_KINDS = ["github", "folder"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

// A source archive that has been uploaded to storage and verified. The
// archive is inspected during the verifying stage, so `detection` is ready
// before the configure screen renders (null if the inspect failed).
export type UploadedSource = {
  key: string;
  fileName: string;
  sizeBytes: number;
  detection: SourceInspectResult | null;
};

// A repo imported from a connected GitHub installation. installationId is the
// provider-credential row id (the server resolves it to the GitHub-side
// numeric installation id); repoFullName is "owner/repo".
export type GitSource = {
  installationId: string;
  repoFullName: string;
  repoName: string;
  defaultBranch: string;
};

export type SourceSelection = {
  kind: SourceKind;
  upload?: UploadedSource;
  git?: GitSource;
};

// What the server reported after inspecting the uploaded archive.
// null while loading or when the inspect call failed (the form still works
// off its defaults).
export type Detection = SourceInspectResult | null;

export type DetectStatus = "idle" | "loading" | "done" | "error";

// Input to the configure step. One shared step serves both sources: an
// uploaded+inspected archive, or a connected git repo whose tree stands in for
// the archive detection. ConfigureStep seeds its form from whichever it gets.
export type ConfigureSource =
  | {
      kind: "upload";
      key: string;
      fileName: string;
      name: string;
      detection: SourceInspectResult | null;
    }
  | {
      kind: "git";
      installationId: string;
      repoFullName: string;
      repoName: string;
      defaultBranch: string;
    };

// What ConfigureStep emits on Deploy. `builder` is always dockerfile today
// (the only shipped build method); `networkScope` carries the
// public/project/workspace reachability choice.
export type DeployConfig = {
  name: string;
  builder: ServiceBuilder;
  dockerfilePath: string;
  buildContext: string;
  port: number;
  networkScope: NetworkScope;
  envVars: EnvVarEntry[];
  // Set for git sources: the branch the deploy tracks. Undefined for uploads.
  branch?: string;
  // Existing project to deploy into, or null to auto-create a fresh project.
  projectId: string | null;
};
