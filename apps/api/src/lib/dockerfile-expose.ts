// EXPOSE <port>[/proto] [<port> ...]. Takes the first literal port; an
// EXPOSE that only references a build arg (EXPOSE ${PORT}) yields no match
// and the caller keeps its default. Shared by the upload inspector
// (inspect-archive) and the git Dockerfile probe (routes/github) so both
// source paths detect the port identically.
export function parseExposePort(dockerfile: string): number | null {
  for (const line of dockerfile.split("\n")) {
    const m = line.match(/^\s*EXPOSE\s+(.+)$/i);
    const rest = m?.[1];
    if (!rest) continue;
    const port = rest.match(/\d+/)?.[0];
    if (!port) continue;
    const n = Number.parseInt(port, 10);
    if (n >= 1 && n <= 65535) return n;
  }
  return null;
}
