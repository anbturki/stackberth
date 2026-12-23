"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
import {
  createTemplateInstance,
  type ListProjectOptions,
  listTemplateVersions,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

type ProjectRow = NonNullable<ListProjectOptions>[number];

export function InstallTemplateDialog({
  templateId,
  templateSlug,
  projects,
}: {
  templateId: string;
  templateSlug: string;
  projects: ProjectRow[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<
    { id: string; version: string; deprecatedAt: string | null }[]
  >([]);
  const [versionId, setVersionId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [slug, setSlug] = useState(templateSlug);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const { data } = await listTemplateVersions(templateId);
      const list = data ?? [];
      setVersions(list);
      if (list[0]) setVersionId(list[0].id);
    })();
  }, [open, templateId]);

  async function handleInstall() {
    if (!projectId || !versionId || !slug) {
      toast.error("project, version, and slug are required");
      return;
    }
    setPending(true);
    const { error } = await createTemplateInstance({
      projectId,
      templateVersionId: versionId,
      slug,
      overrides: {},
      attachToAllServices: false,
      attachTargets: [],
    });
    setPending(false);
    if (error) {
      toast.error(extractApiError(error));
      return;
    }
    toast.success(`installing ${slug}`);
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Install</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Install {templateSlug}</DialogTitle>
          <DialogDescription>
            Pick a project + version, then pick a slug for this instance. Attach
            policy defaults to none; configure later from the instance row.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="project">Project</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger id="project">
                <SelectValue placeholder="Choose a project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.slug}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="version">Version</Label>
            <Select value={versionId} onValueChange={setVersionId}>
              <SelectTrigger id="version">
                <SelectValue placeholder="Choose a version" />
              </SelectTrigger>
              <SelectContent>
                {versions.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.version}
                    {v.deprecatedAt ? " (deprecated)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="slug">Instance slug</Label>
            <Input
              id="slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="e.g. redpanda-prod"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button onClick={handleInstall} disabled={pending}>
            {pending ? "Installing..." : "Install"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
