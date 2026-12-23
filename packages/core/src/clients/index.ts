// Typed SDK wrappers per provider. Server-only (k8s, ArgoCD, ...). Pure
// clients - take credentials in, return typed results out. No caching, no
// scheduling, no DB access.
//
// **One DIRECTORY per provider, not one file.** Each provider's directory
// contains small single-responsibility files; the directory's index.ts
// re-exports the public surface. See clients/k8s/ as the worked example.

export * as argocd from "./argocd";
export * as cloudflare from "./cloudflare";
export * as email from "./email";
export * as github from "./github";
export * as helm from "./helm";
export * as k8s from "./k8s";
export * as longhorn from "./longhorn";
export * as registry from "./registry";
export * as sourceStore from "./source-store";
export * as tailscale from "./tailscale";
