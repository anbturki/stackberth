"use client";

import { FieldBrowse } from "./field-browse";

interface Props {
  dockerfilePath: string;
  buildContext: string;
  onEditDockerfile: () => void;
  onEditContext: () => void;
}

// Dockerfile path + build context, seeded from detection. Each is read-only
// with an Edit button that opens the source-tree picker (DirPicker).
export function BuildConfigFields({
  dockerfilePath,
  buildContext,
  onEditDockerfile,
  onEditContext,
}: Props) {
  return (
    <div className="bg-secondary/40 grid grid-cols-1 gap-4 rounded-md border p-4 sm:grid-cols-2">
      <FieldBrowse
        label="Dockerfile path"
        htmlFor="dockerfile-path"
        value={dockerfilePath}
        onEdit={onEditDockerfile}
      />
      <FieldBrowse
        label="Build context"
        htmlFor="build-context"
        value={buildContext}
        onEdit={onEditContext}
      />
    </div>
  );
}
