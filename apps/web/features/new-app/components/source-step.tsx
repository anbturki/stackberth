"use client";

import { Code2, FolderOpen, type LucideIcon } from "lucide-react";
import type { GitSource, SourceKind, SourceSelection } from "../types";
import { RepoPickerPanel } from "./repo-picker-panel";
import { SourcePickButton } from "./source-pick-button";
import { UploadZone } from "./upload-zone";

interface Props {
  selection: SourceSelection | null;
  onSelect: (s: SourceSelection) => void;
  onImportGit: (git: GitSource) => void;
}

const SOURCE_PICKS: ReadonlyArray<{
  kind: SourceKind;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  disabled: boolean;
}> = [
  {
    kind: "github",
    icon: Code2,
    title: "GitHub repository",
    subtitle: "Import a repo and build from its Dockerfile",
    disabled: false,
  },
  {
    kind: "folder",
    icon: FolderOpen,
    title: "Project folder",
    subtitle: "Drag in files - no Git required",
    disabled: false,
  },
];

export function SourceStep({ selection, onSelect, onImportGit }: Props) {
  const activeKind = selection?.kind ?? "folder";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SOURCE_PICKS.map((pick) => (
          <SourcePickButton
            key={pick.kind}
            icon={pick.icon}
            title={pick.title}
            subtitle={pick.subtitle}
            active={activeKind === pick.kind && !pick.disabled}
            disabled={pick.disabled}
            onClick={() => onSelect({ kind: pick.kind })}
          />
        ))}
      </div>
      <div className="border bg-card p-3.5">
        {activeKind === "folder" ? (
          <UploadZone
            upload={selection?.upload}
            onUploaded={(u) => onSelect({ kind: "folder", upload: u })}
          />
        ) : (
          <RepoPickerPanel onImport={onImportGit} />
        )}
      </div>
    </div>
  );
}
