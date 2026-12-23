// Shiki language id for a repo path. Unknown extensions fall back to
// plaintext, which highlights nothing but still renders + numbers lines.
const PLAIN_TEXT = "text";

const BY_EXTENSION: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  mdx: "mdx",
  css: "css",
  scss: "scss",
  html: "html",
  svg: "xml",
  xml: "xml",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  fish: "shell",
  sql: "sql",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  lua: "lua",
  vue: "vue",
  svelte: "svelte",
  astro: "astro",
  graphql: "graphql",
  gql: "graphql",
  prisma: "prisma",
  tf: "terraform",
  env: "dotenv",
};

// Extension-less files whose name alone identifies the language.
const BY_FILENAME: Record<string, string> = {
  dockerfile: "docker",
  containerfile: "docker",
  makefile: "make",
  gitignore: "ignore",
  dockerignore: "ignore",
  npmrc: "ini",
  editorconfig: "ini",
};

export function langFromPath(path: string): string {
  const name = (path.split("/").pop() ?? path).toLowerCase();
  const byName = BY_FILENAME[name.replace(/^\./, "")];
  if (byName) return byName;
  const ext = name.includes(".") ? (name.split(".").pop() ?? "") : "";
  return BY_EXTENSION[ext] ?? PLAIN_TEXT;
}
