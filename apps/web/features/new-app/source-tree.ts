// Reconstruct a directory tree from the inspector's flat path lists so the
// Dockerfile-path / build-context pickers can show the source's real layout.
// Directories come from `directories` (which includes the "." root); each
// detected Dockerfile is added as a file leaf under its parent dir so the
// Dockerfile picker can show where they live. Selection is always a directory.

export type SourceTreeNode = {
  name: string;
  path: string;
  dir: boolean;
  children?: SourceTreeNode[];
};

function sortNodes(nodes: SourceTreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const n of nodes) if (n.children) sortNodes(n.children);
}

export function buildSourceTree(
  directories: string[],
  dockerfiles: string[],
): SourceTreeNode[] {
  const roots: SourceTreeNode[] = [];
  const byPath = new Map<string, SourceTreeNode>();

  // "" / "." is the root row, not a node; every other dir is created with all
  // its ancestors so a deep path like "packages/api" nests correctly.
  function ensureDir(path: string): SourceTreeNode | null {
    if (path === "" || path === ".") return null;
    const existing = byPath.get(path);
    if (existing) return existing;
    const slash = path.lastIndexOf("/");
    const name = slash === -1 ? path : path.slice(slash + 1);
    const node: SourceTreeNode = { name, path, dir: true, children: [] };
    byPath.set(path, node);
    const parent = ensureDir(slash === -1 ? "" : path.slice(0, slash));
    (parent?.children ?? roots).push(node);
    return node;
  }

  for (const d of directories) ensureDir(d);

  for (const f of dockerfiles) {
    const slash = f.lastIndexOf("/");
    const name = slash === -1 ? f : f.slice(slash + 1);
    const parent = ensureDir(slash === -1 ? "" : f.slice(0, slash));
    (parent?.children ?? roots).push({ name, path: f, dir: false });
  }

  sortNodes(roots);
  return roots;
}
