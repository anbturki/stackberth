"use client";

import { FormSelect } from "@/components/forms/form-select";
import { useProjectOptions } from "../hooks/use-project-options";

// Radix Select items can't carry an empty value, so a sentinel stands in for
// the "create a new project" choice. The parent maps it back to `null`.
const CREATE_NEW = "__create_new__";

export function ProjectSelect({
  value,
  onChange,
  label = "Project",
}: {
  // null = create a new project (server auto-creates); a project id = land the
  // resource in that existing project.
  value: string | null;
  onChange: (projectId: string | null) => void;
  label?: string;
}) {
  const { data: projects, isLoading, error } = useProjectOptions();

  const options = [
    { value: CREATE_NEW, label: "Create new project" },
    ...(projects ?? []).map((p) => ({ value: p.id, label: p.displayName })),
  ];

  return (
    <div className="space-y-1">
      <FormSelect
        label={label}
        options={options}
        value={value ?? CREATE_NEW}
        onValueChange={(next) => onChange(next === CREATE_NEW ? null : next)}
        placeholder={isLoading ? "Loading projects..." : "Create new project"}
      />
      {error ? (
        <p className="text-muted-foreground text-xs">
          Could not load projects; a new one will be created.
        </p>
      ) : null}
    </div>
  );
}
