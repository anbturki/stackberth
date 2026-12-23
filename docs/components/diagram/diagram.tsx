import { readFile } from "node:fs/promises";
import path from "node:path";
import { cn } from "@/lib/cn";
import styles from "./diagram.module.css";

export const DIAGRAMS = [
  "app-deployment",
  "architecture",
  "cluster-join",
  "cluster-reach",
  "get-started",
  "mcp-access",
  "network-rules",
  "self-host",
] as const;
export type DiagramName = (typeof DIAGRAMS)[number];

type DiagramProps = {
  name: DiagramName;
  alt: string;
  caption: string;
};

export function Diagram({ name, alt, caption }: DiagramProps) {
  return (
    <figure className={cn("not-prose", styles.figure)}>
      <div className={styles.drawing} role="img" aria-label={alt}>
        <Drawing file={name} className={styles.wide} />
        <Drawing file={`${name}-narrow`} className={styles.narrow} />
      </div>
      <figcaption className={styles.caption}>{caption}</figcaption>
    </figure>
  );
}

type DrawingProps = { file: string; className: string };

/** Inlined, because an image file cannot follow the page's theme or fonts. */
async function Drawing({ file, className }: DrawingProps) {
  const svg = await readFile(
    path.join(process.cwd(), "diagrams", `${file}.svg`),
    "utf8",
  );
  return (
    <div
      className={className}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the files are part of this repository
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
