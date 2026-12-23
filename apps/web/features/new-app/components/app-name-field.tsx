"use client";

import { STACKBERTH_INTERNAL_SUFFIX } from "@aliturki/stackberth-common/constants";
import { deriveProjectSlug } from "@aliturki/stackberth-common/schemas";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  value: string;
  onChange: (v: string) => void;
}

export function AppNameField({ value, onChange }: Props) {
  const slug = deriveProjectSlug(value || "app");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="new-app-name" className="text-[12px] font-semibold">
        App name
      </Label>
      <Input
        id="new-app-name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="my-api"
        autoFocus
        className="font-mono"
      />
      <p className="text-muted-foreground text-[11.5px]">
        Reachable in-org at{" "}
        <span className="font-mono">
          {slug}.{STACKBERTH_INTERNAL_SUFFIX}
        </span>
        .
      </p>
    </div>
  );
}
