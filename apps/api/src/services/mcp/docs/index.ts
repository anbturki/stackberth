import {
  type McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { FilesystemDocsSource } from "./filesystem-source";

export type DocSummary = { id: string; title: string };
export type DocContent = DocSummary & { markdown: string };
export type DocSearchHit = DocSummary & { snippet: string };

// Port: where product docs come from. Adapters are swappable (a bundled
// filesystem today; a CMS or object store later) without touching the tools or
// resource wiring. Kept content-agnostic - the corpus is just markdown.
export interface DocsSource {
  list(): Promise<DocSummary[]>;
  read(id: string): Promise<DocContent | null>;
  search(query: string, limit: number): Promise<DocSearchHit[]>;
}

export const docsSource: DocsSource = new FilesystemDocsSource();

const DOC_MIME_TYPE = "text/markdown";

function docUri(id: string): string {
  return `docs://${id}`;
}

// Registers the doc corpus as one dynamic MCP resource template. The list
// callback enumerates the current corpus per request, so new docs appear with
// no re-registration.
export function registerDocsResources(server: McpServer): void {
  server.registerResource(
    "docs",
    new ResourceTemplate("docs://{id}", {
      list: async () => ({
        resources: (await docsSource.list()).map((doc) => ({
          uri: docUri(doc.id),
          name: doc.id,
          title: doc.title,
          mimeType: DOC_MIME_TYPE,
        })),
      }),
    }),
    {
      title: "Platform docs",
      description:
        "Product documentation for using the platform through this server.",
      mimeType: DOC_MIME_TYPE,
    },
    async (uri, { id }) => {
      const doc = await docsSource.read(String(id));
      if (!doc) throw new Error(`Doc not found: ${String(id)}`);
      return {
        contents: [
          { uri: uri.href, text: doc.markdown, mimeType: DOC_MIME_TYPE },
        ],
      };
    },
  );
}
