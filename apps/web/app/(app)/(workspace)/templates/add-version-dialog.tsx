"use client";

import { templateSpecSchema } from "@aliturki/stackberth-common/schemas";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { createTemplateVersion } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

type PortRow = { name: string; containerPort: string; protocol: "TCP" | "UDP" };
type EnvRow = { name: string; value: string };

export function AddVersionDialog({
  templateId,
  templateSlug,
}: {
  templateId: string;
  templateSlug: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const [version, setVersion] = useState("");
  const [image, setImage] = useState("");
  const [ports, setPorts] = useState<PortRow[]>([]);
  const [envs, setEnvs] = useState<EnvRow[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [specJson, setSpecJson] = useState("");

  function reset() {
    setVersion("");
    setImage("");
    setPorts([]);
    setEnvs([]);
    setAdvancedOpen(false);
    setSpecJson("");
  }

  async function submit() {
    if (!version.trim()) {
      toast.error("Version is required");
      return;
    }
    let spec: unknown;
    if (specJson.trim()) {
      try {
        spec = JSON.parse(specJson);
      } catch (err) {
        toast.error(`Invalid JSON: ${(err as Error).message}`);
        return;
      }
    } else {
      if (!image.trim()) {
        toast.error("Image is required (or paste full JSON spec)");
        return;
      }
      spec = {
        image: image.trim(),
        ports: ports
          .filter((p) => p.name && p.containerPort)
          .map((p) => ({
            name: p.name,
            containerPort: Number(p.containerPort),
            protocol: p.protocol,
          })),
        env: envs
          .filter((e) => e.name)
          .map((e) => ({
            name: e.name,
            value: { from: "literal" as const, value: e.value },
          })),
      };
    }

    const parsed = templateSpecSchema.safeParse(spec);
    if (!parsed.success) {
      toast.error(
        `Spec invalid: ${parsed.error.issues[0]?.message ?? "unknown"}`,
      );
      return;
    }

    setPending(true);
    const res = await createTemplateVersion(templateId, {
      version: version.trim(),
      spec: parsed.data,
    });
    setPending(false);
    if (res.error) {
      toast.error(extractApiError(res.error));
      return;
    }
    toast.success(`${templateSlug} ${version} added`);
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
        <Button variant="outline" size="sm" className="h-7 gap-1">
          <Plus className="h-3.5 w-3.5" />
          Version
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add version to {templateSlug}</DialogTitle>
          <DialogDescription>
            Bump the version string and provide the container spec. Existing
            instances stay on their pinned version until upgraded.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Version" id="v-ver">
              <Input
                id="v-ver"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.1.0"
                className="font-mono"
              />
            </Field>
            <Field label="Container image" id="v-img">
              <Input
                id="v-img"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder="getmeili/meilisearch:v1.11"
                className="font-mono"
                disabled={specJson.trim() !== ""}
              />
            </Field>
          </div>

          <PortsEditor
            ports={ports}
            setPorts={setPorts}
            disabled={specJson.trim() !== ""}
          />
          <EnvsEditor
            envs={envs}
            setEnvs={setEnvs}
            disabled={specJson.trim() !== ""}
          />

          <div className="border-t pt-3">
            <button
              type="button"
              onClick={() => setAdvancedOpen((o) => !o)}
              className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[12px]"
            >
              {advancedOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Advanced (raw JSON spec)
            </button>
            {advancedOpen ? (
              <div className="mt-2 space-y-1.5">
                <Textarea
                  value={specJson}
                  onChange={(e) => setSpecJson(e.target.value)}
                  rows={8}
                  className="font-mono text-[11.5px]"
                  placeholder='{ "image": "...", "ports": [...], "env": [...], "storage": { "size": "10Gi", "mountPath": "/data" } }'
                />
                <p className="text-muted-foreground text-[11px]">
                  When set, this overrides the form above and is validated
                  against templateSpecSchema.
                </p>
              </div>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Adding..." : "Add version"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PortsEditor({
  ports,
  setPorts,
  disabled,
}: {
  ports: PortRow[];
  setPorts: (p: PortRow[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-[12px]">Ports</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7"
          disabled={disabled}
          onClick={() =>
            setPorts([
              ...ports,
              { name: "", containerPort: "", protocol: "TCP" },
            ])
          }
        >
          <Plus className="h-3.5 w-3.5" />
          Port
        </Button>
      </div>
      {ports.length === 0 ? (
        <p className="text-muted-foreground text-[11.5px]">
          No ports. Add one if the template serves traffic.
        </p>
      ) : (
        <div className="bg-card overflow-hidden rounded-lg border">
          {ports.map((p, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: row order is stable; index is the natural key for unsaved rows
              key={i}
              className="border-border/60 grid grid-cols-[1fr_120px_72px_auto] items-center gap-2 border-b px-3 py-1.5 last:border-b-0"
            >
              <Input
                value={p.name}
                onChange={(e) => {
                  const next = [...ports];
                  next[i] = { ...p, name: e.target.value };
                  setPorts(next);
                }}
                placeholder="http"
                className="h-7 font-mono text-[12px]"
                disabled={disabled}
              />
              <Input
                value={p.containerPort}
                onChange={(e) => {
                  const next = [...ports];
                  next[i] = { ...p, containerPort: e.target.value };
                  setPorts(next);
                }}
                placeholder="8080"
                inputMode="numeric"
                className="h-7 font-mono text-[12px]"
                disabled={disabled}
              />
              <Input
                value={p.protocol}
                onChange={(e) => {
                  const next = [...ports];
                  next[i] = {
                    ...p,
                    protocol: e.target.value === "UDP" ? "UDP" : "TCP",
                  };
                  setPorts(next);
                }}
                className="h-7 font-mono text-[12px]"
                disabled={disabled}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setPorts(ports.filter((_, idx) => idx !== i))}
                disabled={disabled}
                aria-label="Remove"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EnvsEditor({
  envs,
  setEnvs,
  disabled,
}: {
  envs: EnvRow[];
  setEnvs: (e: EnvRow[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-[12px]">Default env vars (literal values)</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7"
          disabled={disabled}
          onClick={() => setEnvs([...envs, { name: "", value: "" }])}
        >
          <Plus className="h-3.5 w-3.5" />
          Env
        </Button>
      </div>
      {envs.length === 0 ? (
        <p className="text-muted-foreground text-[11.5px]">
          No env defaults. Generated secrets and connection env land via raw
          JSON.
        </p>
      ) : (
        <div className="bg-card overflow-hidden rounded-lg border">
          {envs.map((e, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: row order is stable; index is the natural key for unsaved rows
              key={i}
              className="border-border/60 grid grid-cols-[minmax(0,200px)_1fr_auto] items-center gap-2 border-b px-3 py-1.5 last:border-b-0"
            >
              <Input
                value={e.name}
                onChange={(ev) => {
                  const next = [...envs];
                  next[i] = { ...e, name: ev.target.value };
                  setEnvs(next);
                }}
                placeholder="LOG_LEVEL"
                className="h-7 font-mono text-[12px]"
                disabled={disabled}
              />
              <Input
                value={e.value}
                onChange={(ev) => {
                  const next = [...envs];
                  next[i] = { ...e, value: ev.target.value };
                  setEnvs(next);
                }}
                placeholder="info"
                className="h-7 font-mono text-[12px]"
                disabled={disabled}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setEnvs(envs.filter((_, idx) => idx !== i))}
                disabled={disabled}
                aria-label="Remove"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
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
