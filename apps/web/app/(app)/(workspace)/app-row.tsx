import { STACKBERTH_INTERNAL_SUFFIX } from "@aliturki/stackberth-common/constants";
import {
  NETWORK_SCOPES,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { ExternalLink, FolderGit2, Globe, Lock, Package } from "lucide-react";
import Link from "next/link";
import { IconTile } from "@/components/common/icon-tile";
import { STATUS_TONE_BADGE } from "@/components/common/status-tone";
import { Badge } from "@/components/ui/badge";
import { networkScopeLabel } from "@/features/services";
import { RuntimePill } from "@/features/services/components/runtime-pill";
import type { ListProjects } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/format";
import { ProjectChip } from "./project-chip";

type App = NonNullable<ListProjects>[number];

function SourceTag({ sourceKind }: { sourceKind: App["sourceKind"] }) {
  if (sourceKind === SOURCE_KIND.UPLOAD) {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
        <Package className="size-3" />
        Uploaded
      </span>
    );
  }
  if (sourceKind === SOURCE_KIND.GIT) {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
        <FolderGit2 className="size-3" />
        GitHub
      </span>
    );
  }
  return null;
}

// Public apps link out to their HTTPS hostname; non-public apps show the
// in-cluster address. z-10 keeps the external link clickable above the row's
// stretched navigation link (the ::after overlay on the title).
function AddressCell({ app }: { app: App }) {
  if (app.networkScope === NETWORK_SCOPES.PUBLIC) {
    if (!app.hostname) {
      return (
        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[11.5px]">
          <Globe className="size-3 shrink-0" />
          URL assigned on first deploy
        </span>
      );
    }
    return (
      <a
        href={`https://${app.hostname}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-muted-foreground hover:text-primary relative z-10 flex min-w-0 items-center gap-1.5 text-[11.5px]"
      >
        <Globe className="text-ok size-3 shrink-0" />
        <span className="min-w-0 truncate font-mono">{app.hostname}</span>
        <ExternalLink className="size-3 shrink-0" />
      </a>
    );
  }
  return (
    <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-[11.5px]">
      <Lock className="size-3 shrink-0" />
      <span className="min-w-0 truncate font-mono">
        {app.slug}.{STACKBERTH_INTERNAL_SUFFIX}
      </span>
    </span>
  );
}

export function AppRow({ app }: { app: App }) {
  const isPublic = app.networkScope === NETWORK_SCOPES.PUBLIC;
  return (
    <div className="hover:bg-accent relative flex items-center gap-4 border-b px-4 py-3 transition-colors last:border-b-0">
      <IconTile kind="app" />
      <div className="w-44 min-w-0 shrink-0">
        <Link
          href={`/${app.projectSlug}?service=${app.slug}`}
          className="block truncate text-[13.5px] font-semibold after:absolute after:inset-0"
        >
          {app.displayName}
        </Link>
        <div className="text-muted-foreground truncate font-mono text-[11px]">
          {app.slug}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <AddressCell app={app} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ProjectChip
          slug={app.projectSlug}
          displayName={app.projectDisplayName}
        />
        <Badge
          variant="outline"
          className={isPublic ? STATUS_TONE_BADGE.ok : STATUS_TONE_BADGE.idle}
        >
          {networkScopeLabel(app.networkScope)}
        </Badge>
        {app.sourceKind ? <SourceTag sourceKind={app.sourceKind} /> : null}
      </div>
      <div className="shrink-0">
        <RuntimePill runtime={app.runtime} />
      </div>
      <span className="text-muted-foreground w-24 shrink-0 text-right text-[11px] whitespace-nowrap">
        {formatRelativeTime(app.createdAt)}
      </span>
    </div>
  );
}
