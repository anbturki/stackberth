# Documentation site

Fumadocs on Next.js, exported as static files. Pages live in `content/docs`. Diagrams live in `diagrams`, one wide and one narrow SVG each. Their colours are CSS variables from `app/palette.css`.

```bash
bun install
bun run dev         # http://localhost:3605
bun run typecheck
bun run build       # writes out/
bun run share-card  # draws public/og/home.png from out/, needs Google Chrome
```

| Variable         | Default | Use                                    |
| ---------------- | ------- | -------------------------------------- |
| `DOCS_BASE_PATH` | empty   | Path prefix, for example `/stackberth` |

The public address is `SITE_ORIGIN` in `lib/shared.ts`. A change of address also needs the route in `wrangler.jsonc` and the environment URL in `.github/workflows/docs.yml`.

This package has its own `bun.lock` and is not part of the root workspace.
