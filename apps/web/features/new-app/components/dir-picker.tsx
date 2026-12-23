"use client";

import { ChevronRight, File, Folder } from "lucide-react";
import { useMemo, useState } from "react";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import type { SourceTreeNode } from "../source-tree";

function filterDirs(nodes: SourceTreeNode[]): SourceTreeNode[] {
  return nodes
    .filter((n) => n.dir)
    .map((n) => ({
      ...n,
      children: n.children ? filterDirs(n.children) : n.children,
    }));
}

// Parent directories of a path, so the tree opens with the current selection
// already visible. "a/b/c" -> ["a", "a/b"].
function ancestorsOf(path: string): string[] {
  const out: string[] = [];
  const segs = path.split("/");
  let acc = "";
  for (let i = 0; i < segs.length - 1; i++) {
    acc = acc ? `${acc}/${segs[i]}` : (segs[i] ?? "");
    if (acc) out.push(acc);
  }
  return out;
}

function collectDirs(nodes: SourceTreeNode[], into: Set<string>): void {
  for (const n of nodes) {
    if (n.dir) into.add(n.path);
    if (n.children) collectDirs(n.children, into);
  }
}

interface NodeProps {
  node: SourceTreeNode;
  depth: number;
  selected: string;
  expanded: Set<string>;
  onToggle: (path: string) => void;
}

function TreeNode({ node, depth, selected, expanded, onToggle }: NodeProps) {
  const indent = { paddingLeft: 8 + depth * 18 };
  const on = selected === node.path;
  const id = `pick-${node.path}`;
  const Icon = node.dir ? Folder : File;
  const row = (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md py-1.5 text-[12px]",
        on && "bg-accent",
      )}
      style={indent}
    >
      {node.dir ? (
        <button
          type="button"
          onClick={() => onToggle(node.path)}
          className="shrink-0"
          aria-label={expanded.has(node.path) ? "Collapse" : "Expand"}
        >
          <ChevronRight
            className={cn(
              "text-muted-foreground size-4 transition-transform",
              expanded.has(node.path) && "rotate-90",
            )}
          />
        </button>
      ) : (
        <span className="size-4 shrink-0" />
      )}
      <RadioGroupItem id={id} value={node.path} />
      <Label
        htmlFor={id}
        className="flex min-w-0 flex-1 items-center gap-2 font-mono font-normal"
      >
        <Icon
          className={cn(
            "size-3.5 shrink-0",
            on ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span className="truncate">{node.name}</span>
      </Label>
    </div>
  );
  if (!node.dir || !expanded.has(node.path)) return row;
  return (
    <>
      {row}
      {node.children?.map((c) => (
        <TreeNode
          key={c.path}
          node={c}
          depth={depth + 1}
          selected={selected}
          expanded={expanded}
          onToggle={onToggle}
        />
      ))}
    </>
  );
}

interface Props {
  title: string;
  description: string;
  // Display name for the source root row (archive name, no extension).
  sourceLabel: string;
  // Currently-selected path ("." for the source root, a dir, or a file).
  value: string;
  tree: SourceTreeNode[];
  // Build context picks dirs only; the Dockerfile picker also shows the
  // Dockerfile files so the file itself can be selected.
  dirsOnly: boolean;
  onCancel: () => void;
  onPick: (selection: { path: string; dir: boolean }) => void;
}

// Modal source-tree picker. The source root is the top row; every directory
// nests beneath it. Selection is a real radio over dirs (and files, in the
// Dockerfile picker). onPick reports the path and whether it's a directory.
export function DirPicker({
  title,
  description,
  sourceLabel,
  value,
  tree,
  dirsOnly,
  onCancel,
  onPick,
}: Props) {
  const nodes = useMemo(
    () => (dirsOnly ? filterDirs(tree) : tree),
    [tree, dirsOnly],
  );
  const dirPaths = useMemo(() => {
    const set = new Set<string>(["."]);
    collectDirs(nodes, set);
    return set;
  }, [nodes]);
  const initial = value && value.trim() !== "" ? value : ".";
  const [selected, setSelected] = useState(initial);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(ancestorsOf(initial)),
  );
  const toggle = (p: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onCancel()}
      size="md"
      title={title}
      description={description}
      footer={
        <div className="flex w-full items-center justify-between">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              onPick({ path: selected, dir: dirPaths.has(selected) })
            }
          >
            Continue
          </Button>
        </div>
      }
    >
      <RadioGroup
        value={selected}
        onValueChange={setSelected}
        className="-mx-4 max-h-[320px] gap-0 overflow-y-auto border-t px-3 py-2"
      >
        <div
          className={cn(
            "flex items-center gap-2 rounded-md py-1.5 pl-2 text-[12px]",
            selected === "." && "bg-accent",
          )}
        >
          <RadioGroupItem id="pick-root" value="." />
          <Label
            htmlFor="pick-root"
            className="flex min-w-0 flex-1 items-center gap-2 font-mono font-medium"
          >
            <Folder
              className={cn(
                "size-3.5 shrink-0",
                selected === "." ? "text-primary" : "text-muted-foreground",
              )}
            />
            <span className="truncate">
              {sourceLabel}{" "}
              <span className="text-muted-foreground font-normal">(root)</span>
            </span>
          </Label>
        </div>
        {nodes.map((n) => (
          <TreeNode
            key={n.path}
            node={n}
            depth={1}
            selected={selected}
            expanded={expanded}
            onToggle={toggle}
          />
        ))}
      </RadioGroup>
    </Modal>
  );
}
