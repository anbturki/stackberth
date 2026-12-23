"use client";

import {
  SOURCE_NODE_KIND,
  type SourceNode,
} from "@aliturki/stackberth-common/schemas";
import { ChevronDown, ChevronRight, File, Folder } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

export type TreeNode = {
  name: string;
  path: string;
  kind: SourceNode["kind"];
  children: TreeNode[];
};

// The API returns a flat list of full paths; nest them so the tree can
// render, dirs first then files, each level alphabetical.
export function buildTree(nodes: readonly SourceNode[]): TreeNode[] {
  const roots: TreeNode[] = [];
  const byPath = new Map<string, TreeNode>();

  const sorted = [...nodes].sort((a, b) => a.path.localeCompare(b.path));
  for (const node of sorted) {
    const segments = node.path.split("/");
    const name = segments[segments.length - 1] ?? node.path;
    const parentPath = segments.slice(0, -1).join("/");
    const entry: TreeNode = {
      name,
      path: node.path,
      kind: node.kind,
      children: [],
    };
    byPath.set(node.path, entry);
    const parent = parentPath ? byPath.get(parentPath) : undefined;
    if (parent) parent.children.push(entry);
    else roots.push(entry);
  }

  const order = (list: TreeNode[]): TreeNode[] => {
    list.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === SOURCE_NODE_KIND.DIR ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const child of list) order(child.children);
    return list;
  };
  return order(roots);
}

export function FileTree({
  nodes,
  selected,
  onSelect,
}: {
  nodes: readonly SourceNode[];
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  const tree = useMemo(() => buildTree(nodes), [nodes]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const toggle = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <ul className="flex flex-col">
      {tree.map((node) => (
        <TreeRow
          key={node.path}
          node={node}
          depth={0}
          expanded={expanded}
          selected={selected}
          onToggle={toggle}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

function TreeRow({
  node,
  depth,
  expanded,
  selected,
  onToggle,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  expanded: ReadonlySet<string>;
  selected: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  const isDir = node.kind === SOURCE_NODE_KIND.DIR;
  const isOpen = expanded.has(node.path);
  const Chevron = isOpen ? ChevronDown : ChevronRight;

  return (
    <li>
      <button
        type="button"
        onClick={() => (isDir ? onToggle(node.path) : onSelect(node.path))}
        style={{ paddingLeft: `${depth * 12 + 6}px` }}
        className={cn(
          "hover:bg-accent flex h-7 w-full items-center gap-1.5 pr-2 text-left text-[12px] transition-colors",
          selected === node.path
            ? "bg-accent text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {isDir ? (
          <Chevron className="size-3.5 shrink-0" />
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        {isDir ? (
          <Folder className="size-3.5 shrink-0" />
        ) : (
          <File className="size-3.5 shrink-0" />
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {isDir && isOpen ? (
        <ul className="flex flex-col">
          {node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selected={selected}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
