import type { ReactNode } from "react";
import { BootstrapButton } from "./bootstrap-button";

// Each case is a row in the table: matcher + tone + presentation. Adding a
// new error UX = add one row. Matcher stays string-based for now since the
// bootstrap-error column is plain text; when the upstream service starts
// emitting structured codes, swap matches() for a code equality check
// without touching anything else here.
type ErrorTone = "amber" | "destructive";
type BootstrapErrorCase = {
  id: string;
  matches: (raw: string) => boolean;
  tone: ErrorTone;
  title: string;
  body: ReactNode;
};

const TAILSCALE_OAUTH_ADMIN_URL =
  "https://login.tailscale.com/admin/settings/oauth";

function ScopeLink() {
  return (
    <a
      className="underline"
      href={TAILSCALE_OAUTH_ADMIN_URL}
      target="_blank"
      rel="noopener noreferrer"
    >
      Tailscale admin: OAuth clients
    </a>
  );
}

const BOOTSTRAP_ERROR_CASES: readonly BootstrapErrorCase[] = [
  {
    id: "tailscale-unconfigured",
    matches: (r) => r.includes("Tailscale platform credentials not configured"),
    tone: "amber",
    title: "Tailscale credentials not configured",
    body: (
      <p>
        The platform Tailscale OAuth client is missing. Configure it in the
        platform settings and restart the api, then retry.
      </p>
    ),
  },
  {
    id: "tailscale-acl-forbidden",
    matches: (r) =>
      r.includes("/acl -> 403") ||
      (r.includes("acl") && r.includes("permissions")),
    tone: "amber",
    title: "Tailscale OAuth client missing ACL write scope",
    body: (
      <p>
        The platform OAuth client needs{" "}
        <span className="font-mono">policy_file:write</span> to add the
        per-cluster tag to <span className="font-mono">autogroup:admin</span>.
        Edit the client at <ScopeLink />, add the scope, then retry.
      </p>
    ),
  },
  {
    id: "tailscale-oauth-forbidden",
    matches: (r) =>
      r.includes("/oauth/clients -> 403") || r.includes("/keys -> 403"),
    tone: "amber",
    title: "Tailscale OAuth client missing required scope",
    body: (
      <p>
        The platform OAuth client needs{" "}
        <span className="font-mono">auth_keys:write</span> and{" "}
        <span className="font-mono">oauth_keys:write</span>. Edit the client at{" "}
        <ScopeLink />, add the scopes, then retry.
      </p>
    ),
  },
];

const TONE_CLASSES: Record<
  ErrorTone,
  { panel: string; title: string; body: string }
> = {
  amber: {
    panel:
      "rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2.5 dark:bg-amber-950/40",
    title: "text-[12px] font-semibold text-amber-900 dark:text-amber-200",
    body: "mt-1 text-[11.5px] text-amber-900/80 dark:text-amber-200/80",
  },
  destructive: {
    panel:
      "border-destructive/40 bg-destructive/5 rounded-md border px-3 py-2.5",
    title: "text-destructive text-[12px] font-semibold",
    body: "text-destructive/90 mt-1 font-mono text-[11.5px]",
  },
};

export function BootstrapErrorPanel({
  raw,
  canRetry,
  clusterId,
  clusterSlug,
}: {
  raw: string;
  canRetry: boolean;
  clusterId: string;
  clusterSlug: string;
}) {
  const matched = BOOTSTRAP_ERROR_CASES.find((c) => c.matches(raw)) ?? null;
  const tone: ErrorTone = matched?.tone ?? "destructive";
  const classes = TONE_CLASSES[tone];
  return (
    <div className={classes.panel}>
      {matched ? (
        <>
          <p className={classes.title}>{matched.title}</p>
          <div className={classes.body}>{matched.body}</div>
        </>
      ) : (
        <>
          <p className={classes.title}>Bootstrap error</p>
          <p className={classes.body}>{raw}</p>
        </>
      )}
      {canRetry && (
        <div className="mt-3">
          <BootstrapButton
            clusterId={clusterId}
            clusterSlug={clusterSlug}
            label="Retry bootstrap"
            variant={tone}
          />
        </div>
      )}
    </div>
  );
}
