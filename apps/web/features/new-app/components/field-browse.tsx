"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  label: string;
  htmlFor: string;
  value: string;
  onEdit: () => void;
}

// A detected path shown read-only with an Edit button flush against the input
// (same height, no gap). Edit opens the source-tree picker (DirPicker).
export function FieldBrowse({ label, htmlFor, value, onEdit }: Props) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="text-[12px] font-semibold">
        {label}
      </Label>
      <div className="flex">
        <Input
          id={htmlFor}
          value={value}
          disabled
          className="min-w-0 flex-1 rounded-r-none border-r-0 font-mono"
        />
        <Button
          type="button"
          variant="outline"
          className="rounded-l-none"
          onClick={onEdit}
        >
          Edit
        </Button>
      </div>
    </div>
  );
}
