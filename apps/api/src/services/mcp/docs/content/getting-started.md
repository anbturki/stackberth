# Getting started

This server exposes the platform to an AI agent over MCP. Everything is scoped
to a **workspace** (an organization you belong to).

## First steps

1. Call `list_workspaces` to see the organizations you can act in.
2. Call `select_workspace` to choose the active one. Every resource tool then
   operates inside that workspace.
3. Call `whoami` at any time to see who you are, the active workspace, and which
   capabilities your token grants.

## Resource model

Resources nest in this order:

- **Project** - a top-level container for related services.
- **Environment** - a deployment target inside a project (for example
  `production`).
- **Service** - a deployable app. A service builds an image, then deploys it to
  an environment.

Managed services (databases, caches, object stores), clusters, and templates
attach to projects and environments too.

## Plan and limits

Every workspace has a resource plan that caps how much it can run. Call
`get_workspace_limits` to read your plan and its ceiling: the total vCPU,
memory, running instances, volumes, and storage for the whole workspace, plus
the most any single app may use. Check it before creating or scaling an app so
you know your available headroom.

## Builds and deploys

- A **build** turns your source into an image. Each build has ordered **steps**
  (clone, build, deploy); each step captures a log you can read with
  `get_build_step_log`, or read them all at once with `get_build_logs`.
- A **deploy** rolls a built image out to an environment. Once running, tail the
  live pod output with `get_service_logs`.

## Capabilities

Your token carries one of three capability tiers - read, write, or admin. A
higher tier includes the lower ones. If a tool reports that it is not permitted,
your token's scope does not grant it; request a token with the needed scope.
