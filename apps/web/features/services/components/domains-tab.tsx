"use client";

import type { ServiceCustomDomainStatus } from "@aliturki/stackberth-common/constants";
import { STACKBERTH_INTERNAL_SUFFIX } from "@aliturki/stackberth-common/constants";
import {
  NETWORK_SCOPES,
  type NetworkScope,
} from "@aliturki/stackberth-common/schemas";
import { ExternalLink, Globe } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { CopyField } from "@/components/copy-field";
import { CustomDomainCard } from "./custom-domain-card";

export function DomainsTab({
  serviceId,
  slug,
  port,
  networkScope,
  hostname,
  customDomain,
  customDomainStatus,
}: {
  serviceId: string;
  slug: string;
  port: number;
  networkScope: NetworkScope;
  hostname: string | null;
  customDomain: string | null;
  customDomainStatus: ServiceCustomDomainStatus | null;
}) {
  const url = hostname ? `https://${hostname}` : null;
  const internal = `${slug}.${STACKBERTH_INTERNAL_SUFFIX}:${port}`;
  const isPublic = networkScope === NETWORK_SCOPES.PUBLIC;
  return (
    <div className="flex flex-col gap-[18px]">
      {isPublic && (
        <div className="card card-pad">
          <div className="mb-1 text-[12.5px] font-semibold">Public domain</div>
          {url ? (
            <>
              <p className="subtle mb-2.5 text-[11.5px]">
                Served over HTTPS at this address.
              </p>
              <div className="copyfield">
                <Globe className="text-ok h-3 w-3 shrink-0" />
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mono hover:text-primary min-w-0 flex-1 truncate"
                >
                  {hostname}
                </a>
                <CopyButton text={url} iconOnly />
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  aria-label="Open in new tab"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </>
          ) : (
            <p className="subtle text-[11.5px]">
              A public hostname is assigned on the first deployment.
            </p>
          )}
        </div>
      )}

      {isPublic && (
        <CustomDomainCard
          serviceId={serviceId}
          customDomain={customDomain}
          customDomainStatus={customDomainStatus}
        />
      )}

      <div className="card card-pad">
        <div className="mb-1 text-[12.5px] font-semibold">Internal network</div>
        <p className="subtle mb-2.5 text-[11.5px]">
          Reachable in-org from other services over the private network. Not
          exposed publicly.
        </p>
        <CopyField value={internal} />
      </div>
    </div>
  );
}
