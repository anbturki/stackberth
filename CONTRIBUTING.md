# Contributing

Open an issue before a large change, so we can agree on the approach first.

## Set up

You need Bun 1.3 or later, Docker with Compose, and `openssl`.

```bash
bun install
scripts/setup.sh
bun run dev
```

The console runs on http://localhost:3600. The [development guide](https://anbturki.github.io/stackberth/docs/development) explains how to create an admin and sign in.

## Before you open a pull request

```bash
bun run typecheck
bun run lint
bun run test
```

- Keep each pull request to one change.
- Update the pages in `docs/content/docs` when behaviour or settings change.
- Never commit `.env` or real credentials.

## Database changes

1. Edit the schema in `packages/db/src/schema`.
2. Run `bun run db:generate`.
3. Commit the schema and the generated migration together.

Do not write or edit migration files by hand.

## Changes to the npm packages

`stackberth`, `@aliturki/stackberth-common` and `@aliturki/stackberth-core` are published to npm. When you change one, add a changeset:

```bash
bunx changeset
```

Do not change the version in `package.json` yourself. A release tag must match the version of the `stackberth` package, because that command downloads the images with its own version.

## Security problems

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Licence

Contributions are licensed under [Apache-2.0](LICENSE).
