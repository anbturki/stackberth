import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DocContent, DocSearchHit, DocSummary, DocsSource } from "./index";

const CONTENT_DIR = join(import.meta.dir, "content");
const SNIPPET_RADIUS = 120;

type LoadedDoc = { id: string; title: string; markdown: string };

function titleOf(markdown: string, fallback: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m);
  return heading?.[1]?.trim() ?? fallback;
}

function snippetAround(markdown: string, matchIndex: number): string {
  const start = Math.max(0, matchIndex - SNIPPET_RADIUS);
  const end = Math.min(markdown.length, matchIndex + SNIPPET_RADIUS);
  const body = markdown.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "..." : ""}${body}${end < markdown.length ? "..." : ""}`;
}

// Markdown docs bundled next to this module. Loaded once and cached; the corpus
// is whatever `.md` files live in `content/`, so a doc drops in with no code
// change. Kept generic on purpose - no platform-specific coupling.
export class FilesystemDocsSource implements DocsSource {
  private cache: LoadedDoc[] | null = null;

  private async load(): Promise<LoadedDoc[]> {
    if (this.cache) return this.cache;
    const files = (await readdir(CONTENT_DIR)).filter((f) => f.endsWith(".md"));
    const docs = await Promise.all(
      files.sort().map(async (file) => {
        const id = file.replace(/\.md$/, "");
        const markdown = await readFile(join(CONTENT_DIR, file), "utf8");
        return { id, title: titleOf(markdown, id), markdown };
      }),
    );
    this.cache = docs;
    return docs;
  }

  async list(): Promise<DocSummary[]> {
    return (await this.load()).map(({ id, title }) => ({ id, title }));
  }

  async read(id: string): Promise<DocContent | null> {
    return (await this.load()).find((d) => d.id === id) ?? null;
  }

  async search(query: string, limit: number): Promise<DocSearchHit[]> {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const hits: DocSearchHit[] = [];
    for (const doc of await this.load()) {
      const matchIndex = doc.markdown.toLowerCase().indexOf(needle);
      const titleMatch = doc.title.toLowerCase().includes(needle);
      if (matchIndex === -1 && !titleMatch) continue;
      hits.push({
        id: doc.id,
        title: doc.title,
        snippet:
          matchIndex === -1
            ? snippetAround(doc.markdown, 0)
            : snippetAround(doc.markdown, matchIndex),
      });
      if (hits.length >= limit) break;
    }
    return hits;
  }
}
