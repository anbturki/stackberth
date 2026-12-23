"use client";

import { Check, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateManagedService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export function RenameResourceTitle({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);

  function cancel() {
    setValue(name);
    setEditing(false);
  }

  async function save() {
    const next = value.trim();
    if (!next || next === name) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      const res = await updateManagedService(id, { displayName: next });
      if (res.error) {
        toast.error(extractApiError(res.error));
        return;
      }
      toast.success("Name updated");
      setEditing(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <span className="group flex min-w-0 items-center gap-1.5">
        <span className="truncate">{name}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
          aria-label="Rename"
          onClick={() => {
            setValue(name);
            setEditing(true);
          }}
        >
          <Pencil className="size-3.5" />
        </Button>
      </span>
    );
  }

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Input
        autoFocus
        value={value}
        disabled={saving}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") cancel();
        }}
        className="h-7 w-56 text-[14px]"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6 shrink-0"
        aria-label="Save name"
        disabled={saving}
        onClick={save}
      >
        <Check className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6 shrink-0"
        aria-label="Cancel rename"
        disabled={saving}
        onClick={cancel}
      >
        <X className="size-3.5" />
      </Button>
    </span>
  );
}
