# Documentation site

Fumadocs on Next.js, exported as static files. Pages live in `content/docs`. Diagrams live in `diagrams`, one wide and one narrow SVG each. Their colours are CSS variables from `app/palette.css`.

```bash
bun install
bun run dev         # http://localhost:3605
bun run typecheck
bun run build       # writes out/
```

| Variable         | Default                 | Use                                                    |
| ---------------- | ----------------------- | ------------------------------------------------------ |
| `DOCS_BASE_PATH` | empty                   | Path prefix, for example `/stackberth`                 |
| `DOCS_ORIGIN`    | `http://localhost:3605` | Origin used in link previews                           |

This package has its own `bun.lock` and is not part of the root workspace.
