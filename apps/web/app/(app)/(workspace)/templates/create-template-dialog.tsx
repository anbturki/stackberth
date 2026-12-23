"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createTemplate, createTemplateVersion } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

export function CreateTemplateDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const [slug, setSlug] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("dev tools");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [version, setVersion] = useState("1.0.0");
  const [image, setImage] = useState("");

  function reset() {
    setSlug("");
    setDisplayName("");
    setDescription("");
    setCategory("dev tools");
    setVisibility("private");
    setVersion("1.0.0");
    setImage("");
  }

  async function handleCreate() {
    if (!slug || !displayName || !description || !image || !version) {
      toast.error("slug, name, description, image and version are required");
      return;
    }
    setPending(true);

    const tplRes = await createTemplate({
      slug,
      displayName,
      description,
      category,
      icon: null,
      visibility,
    });
    if (tplRes.error || !tplRes.data || !("id" in tplRes.data)) {
      setPending(false);
      toast.error(
        tplRes.error ? extractApiError(tplRes.error) : "create failed",
      );
      return;
    }
    const tplId = tplRes.data.id;

    const verRes = await createTemplateVersion(tplId, {
      version,
      spec: {
        image,
        ports: [],
        env: [],
        resources: {
          requestsCpu: "100m",
          limitsMemory: "512Mi",
        },
        connectionEnvSchema: [],
        generatedSecrets: [],
      },
    });
    setPending(false);
    if (verRes.error) {
      toast.error(
        `${displayName} created but first version failed: ${extractApiError(verRes.error)}`,
      );
      setOpen(false);
      router.refresh();
      return;
    }

    toast.success(`${displayName} created`);
    setOpen(false);
    reset();
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">+ New template</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New template</DialogTitle>
          <DialogDescription>
            One step: identity plus the first version's container image. Add
            ports, env, and overrides from the template page afterwards.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 py-2 sm:grid-cols-2">
          <Field label="Slug" id="t-slug">
            <Input
              id="t-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="e.g. meilisearch"
              className="font-mono"
            />
          </Field>
          <Field label="Display name" id="t-name">
            <Input
              id="t-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Meilisearch"
            />
          </Field>
          <Field label="Category" id="t-cat">
            <Input
              id="t-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. search"
            />
          </Field>
          <Field label="Visibility" id="t-vis">
            <Select
              value={visibility}
              onValueChange={(v) => setVisibility(v as "private" | "public")}
            >
              <SelectTrigger id="t-vis">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private">Private (your org only)</SelectItem>
                <SelectItem value="public">Public (every org)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Description" id="t-desc">
              <Textarea
                id="t-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="One sentence describing what installers get."
              />
            </Field>
          </div>
          <Field label="First version" id="t-ver">
            <Input
              id="t-ver"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0.0"
              className="font-mono"
            />
          </Field>
          <Field label="Container image" id="t-img">
            <Input
              id="t-img"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="getmeili/meilisearch:v1.10"
              className="font-mono"
            />
          </Field>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={pending}>
            {pending ? "Creating..." : "Create template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[12px]">
        {label}
      </Label>
      {children}
    </div>
  );
}
