import { ExternalLink } from "lucide-react";
import { TenantStatusPill } from "./tenant-status-pill";

type Props = {
  url: string;
  tenantId: string;
  kind?: "subdomain" | "customDomain";
};

export function DomainLinkWithStatus({ url, tenantId, kind }: Props) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline"
      >
        {stripScheme(url)}
        <ExternalLink className="h-3 w-3" />
      </a>
      <TenantStatusPill tenantId={tenantId} kind={kind} compact />
    </span>
  );
}

function stripScheme(url: string): string {
  return url.replace(/^https?:\/\//, "");
}
