# Stackberth

Stackberth is a self-hosted, multi-tenant app platform. It deploys apps and databases to K3s nodes that you own, from a web console or an MCP client.

**Status: 0.1.** Expect breaking changes. Some parts are incomplete: for example, Postgres databases are not backed up yet. Each documentation page lists its limits. You need your own Debian or Ubuntu machines to deploy apps.

[Documentation](https://anbturki.github.io/stackberth/)

## Features

- Deploy from a GitHub repository, an uploaded archive or a container image
- Builds from a Dockerfile, run inside your own cluster
- Managed Postgres and Valkey, and object storage on Cloudflare R2
- App addresses with TLS, and custom domains through Cloudflare
- Variables, logs, CPU autoscaling and scale to zero
- Tenants with their own cluster, sign-in host and branding
- Usage tracking and spend caps
- MCP server with OAuth sign-in and three access levels
- One command to turn a machine into a cluster node

## Quickstart

You need Docker with Compose, and Node.js 20.12 or later.

```bash
npx stackberth
```

A setup page opens in your browser. It asks a few questions, installs everything and takes you to sign-in. With Bun, run `bunx stackberth`.

A trial on your own computer shows you the console. To deploy apps, [set up a server](https://anbturki.github.io/stackberth/docs/self-host) and [connect a cluster](https://anbturki.github.io/stackberth/docs/clusters).

## Repository layout

| Path                  | Contents                                          |
| --------------------- | ------------------------------------------------- |
| `apps/web`            | Web console (Next.js)                             |
| `apps/api`            | Api, MCP server and build worker (Elysia on Bun)  |
| `apps/setup`          | Setup page that `npx stackberth` opens            |
| `packages/stackberth` | The `stackberth` command                          |
| `packages/common`     | Constants, schemas and configuration              |
| `packages/core`       | Provider clients and Kubernetes manifest builders |
| `packages/db`         | Database schema, migrations and encryption        |
| `packages/auth`       | Sign-in setup                                     |
| `docs`                | Documentation site                                |
| `examples`            | Terraform example for AWS nodes                   |

## Packages

| Package                                          | Use                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| [`stackberth`](packages/stackberth)              | Installs and runs Stackberth                                         |
| [`@aliturki/stackberth-core`](packages/core)     | Clients for Kubernetes, Cloudflare, Tailscale, GitHub and registries |
| [`@aliturki/stackberth-common`](packages/common) | Shared schemas, constants and configuration                          |

## More

- [Configuration](https://anbturki.github.io/stackberth/docs/reference/configuration)
- [Security model and its limits](https://anbturki.github.io/stackberth/docs/security)
- [Contributing](CONTRIBUTING.md)
- [Report a vulnerability](SECURITY.md)

## Licence

[Apache-2.0](LICENSE)
