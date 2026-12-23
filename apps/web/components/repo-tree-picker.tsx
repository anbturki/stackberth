"use client";

import { ChevronRight, FileCode, Folder } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRepoTree } from "@/features/services/hooks/use-github";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { ScrollArea } from "./ui/scroll-area";

type TreeNode = {
  name: string;
  path: string;
  type: "tree" | "blob";
  children: TreeNode[];
};

function buildTree(entries: Array<{ path: string; type: "tree" | "blob" }>) {
  const root: TreeNode = { name: "", path: "", type: "tree", children: [] };
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  for (const entry of sorted) {
    const parts = entry.path.split("/");
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const isLeaf = i === parts.length - 1;
      const name = parts[i];
      let child = cursor.children.find((c) => c.name === name);
      if (!child) {
        child = {
          name,
          path: parts.slice(0, i + 1).join("/"),
          type: isLeaf ? entry.type : "tree",
          children: [],
        };
        cursor.children.push(child);
      }
      cursor = child;
    }
  }
  return root;
}

function selectablePath(
  node: TreeNode,
  mode: PickerMode,
  filenameMatch?: (n: string) => boolean,
): boolean {
  if (mode === "directory") return node.type === "tree";
  if (node.type !== "blob") return false;
  return filenameMatch ? filenameMatch(node.name) : true;
}

type PickerMode = "directory" | "file";

type TreeRowProps = {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  selected: string;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  mode: PickerMode;
  filenameMatch?: (n: string) => boolean;
  repoName: string;
};

function RadioDot({ selected, dim }: { selected: boolean; dim: boolean }) {
  return (
    <span
      className={cn(
        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border",
        selected ? "border-foreground" : "border-muted-foreground/40",
        dim && "opacity-30",
      )}
      aria-hidden
    >
      {selected ? (
        <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
      ) : null}
    </span>
  );
}

function TypeIcon({ type }: { type: "tree" | "blob" }) {
  return type === "tree" ? (
    <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
  ) : (
    <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
  );
}

function TreeRow({
  node,
  depth,
  expanded,
  selected,
  onToggle,
  onSelect,
  mode,
  filenameMatch,
  repoName,
}: TreeRowProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expanded.has(node.path) || depth === 0;
  const canSelect =
    depth === 0
      ? mode === "directory"
      : selectablePath(node, mode, filenameMatch);
  const isSelected = selected === (depth === 0 ? "." : node.path);
  const label = depth === 0 ? `${repoName} (root)` : node.name;
  const indent = depth * 16;

  return (
    <div>
      <div
        className="flex items-center gap-1"
        style={{ paddingLeft: `${indent + 2}px` }}
      >
        {hasChildren && depth > 0 ? (
          <button
            type="button"
            className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            onClick={() => onToggle(node.path)}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            <ChevronRight
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                isExpanded && "rotate-90",
              )}
            />
          </button>
        ) : (
          <span className="w-4" />
        )}
        {canSelect ? (
          <button
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(depth === 0 ? "." : node.path)}
            className={cn(
              "flex flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-[13px] hover:bg-secondary",
              isSelected && "bg-secondary",
            )}
          >
            <RadioDot selected={isSelected} dim={false} />
            <TypeIcon type={node.type} />
            <span className="truncate font-mono">{label}</span>
          </button>
        ) : (
          <span className="flex flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-[13px] text-muted-foreground">
            <RadioDot selected={false} dim />
            <TypeIcon type={node.type} />
            <span className="truncate font-mono">{label}</span>
          </span>
        )}
      </div>
      {hasChildren && isExpanded ? (
        <div>
          {node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selected={selected}
              onToggle={onToggle}
              onSelect={onSelect}
              mode={mode}
              filenameMatch={filenameMatch}
              repoName={repoName}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type RepoTreePickerProps = {
  installationId: string | null;
  ownerRepo: string | null;
  ref: string | null;
  value: string;
  onChange: (path: string) => void;
  mode: PickerMode;
  filenameMatch?: (n: string) => boolean;
  title: string;
  description: string;
  triggerLabel?: string;
};

export function RepoTreePicker({
  installationId,
  ownerRepo,
  ref,
  value,
  onChange,
  mode,
  filenameMatch,
  title,
  description,
  triggerLabel,
}: RepoTreePickerProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(value);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const treeQuery = useRepoTree(installationId, ownerRepo, ref);
  const repoName = ownerRepo?.split("/")[1] ?? "repo";

  const tree = useMemo(
    () => (treeQuery.data ? buildTree(treeQuery.data.entries) : null),
    [treeQuery.data],
  );

  useEffect(() => {
    if (open) setPending(value);
  }, [open, value]);

  // Auto-expand to reveal the current selection.
  useEffect(() => {
    if (!open || !value || value === ".") return;
    const parts = value.split("/");
    const next = new Set<string>();
    for (let i = 1; i < parts.length; i++) {
      next.add(parts.slice(0, i).join("/"));
    }
    setExpanded((prev) => new Set([...prev, ...next]));
  }, [open, value]);

  const disabled = !installationId || !ownerRepo || !ref;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          {triggerLabel ?? "Browse"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="rounded-md border bg-card">
          <div className="flex items-center gap-2 border-b px-3 py-2 text-[12px] text-muted-foreground">
            <span className="truncate font-mono">{ownerRepo ?? "-"}</span>
            <span>·</span>
            <span className="truncate font-mono">{ref ?? "-"}</span>
          </div>
          <ScrollArea className="h-[320px]">
            {treeQuery.isLoading ? (
              <div className="p-4 text-[12px] text-muted-foreground">
                Loading...
              </div>
            ) : treeQuery.error ? (
              <div className="p-4 text-[12px] text-destructive">
                {treeQuery.error.message}
              </div>
            ) : tree ? (
              <div className="p-2">
                <TreeRow
                  node={tree}
                  depth={0}
                  expanded={expanded}
                  selected={pending}
                  onToggle={(path) =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(path)) next.delete(path);
                      else next.add(path);
                      return next;
                    })
                  }
                  onSelect={setPending}
                  mode={mode}
                  filenameMatch={filenameMatch}
                  repoName={repoName}
                />
                {treeQuery.data?.truncated ? (
                  <p className="px-2 pt-2 text-[11px] text-amber-600">
                    Tree truncated by GitHub (repo too large). Some paths are
                    hidden; type them manually if needed.
                  </p>
                ) : null}
              </div>
            ) : null}
          </ScrollArea>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onChange(pending);
              setOpen(false);
            }}
            disabled={!pending}
          >
            Continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
