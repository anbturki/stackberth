"use client";

import {
  type BuildJob,
  type Environment,
  type Service,
  type ServiceDeploy,
  type ServiceEnvChangeStrategy,
  SOURCE_KIND,
} from "@aliturki/stackberth-common/schemas";
import { ExternalLink, Globe, Lock } from "lucide-react";
import { IconTile } from "@/components/common/icon-tile";
import { useUrlState } from "@/hooks/use-url-state";
import { useServiceDetail } from "../api";
import {
  APP_TAB_IDS,
  type AppTabId,
  DEFAULT_APP_SECTION,
} from "../app-sections";
import { isUploadSource, UploadSourceLabel } from "../source-ref";
import type { EnrichedService } from "../types";
import { DomainsTab } from "./domains-tab";
import { EnvVarsTab } from "./env-vars-tab";
import { LogsTab } from "./logs-tab";
import { ServicePipelinePanel } from "./pipeline-panel";
import { RedeployServiceButton } from "./redeploy-button";
import { RuntimePill } from "./runtime-pill";
import { ServiceSettingsTab } from "./service-settings-tab";
import { UploadNewVersionButton } from "./upload-new-version-button";

export function ServiceDetailView({
  project,
  service: initialService,
  initialBuilds,
  initialDeploys,
  environments,
}: {
  project: { slug: string };
  service: EnrichedService;
  initialBuilds: BuildJob[];
  initialDeploys: ServiceDeploy[];
  environments: Environment[];
}) {
  // Re-fetches GET /api/services/:id every 30s while the tab is visible,
  // on window focus, and on network reconnect. The backend reads Pod state
  // + events live from the cluster on every call, so this is sufficient
  // for live runtime visibility without any new SSE plumbing.
  const service = useServiceDetail(initialService.id, initialService);
  const url = service.hostname ? `https://${service.hostname}` : null;
  const [tab] = useUrlState<AppTabId>({
    param: "tab",
    defaultValue: DEFAULT_APP_SECTION,
    values: APP_TAB_IDS,
  });
  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-5">
      <div className="page-head">
        <div className="ph-text flex items-start gap-3">
          <IconTile kind="app" size={40} />
          <div className="min-w-0">
            <h1 className="page-title">
              <span className="mono truncate">{service.displayName}</span>
              <RuntimePill runtime={service.runtime} />
            </h1>
            <p className="page-sub flex flex-wrap items-center gap-2">
              {url ? (
                <a
                  className="page-host min-w-0"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Globe className="h-3 w-3 shrink-0" />
                  <span className="mono truncate">{service.hostname}</span>
                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-3 w-3" />
                  Internal only
                </span>
              )}
              {isUploadSource(service.sourceKind) ? (
                <>
                  <span className="sep-dot" />
                  <UploadSourceLabel />
                </>
              ) : service.repoFullName ? (
                <>
                  <span className="sep-dot" />
                  <span className="mono">
                    {service.repoFullName}
                    {service.defaultBranch ? `@${service.defaultBranch}` : ""}
                  </span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <div className="page-actions">
          <RedeployServiceButton
            serviceId={service.id}
            projectSlug={project.slug}
            serviceSlug={service.slug}
            disabledReason={resolveDeployBlockReason(service)}
          />
          {isUploadSource(service.sourceKind) ? (
            <UploadNewVersionButton
              serviceId={service.id}
              projectSlug={project.slug}
              serviceSlug={service.slug}
              disabledReason={resolveDeployBlockReason(service)}
            />
          ) : null}
        </div>
      </div>
      {service.runtime.message ? (
        <p className="text-muted-foreground -mt-3 text-[11.5px]">
          {service.runtime.message}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col pt-4">
        {tab === "deployments" && (
          <ServicePipelinePanel
            serviceId={service.id}
            projectSlug={project.slug}
            serviceSlug={service.slug}
            initialBuilds={initialBuilds}
            initialDeploys={initialDeploys}
            environments={environments}
            runtime={service.runtime}
          />
        )}
        {tab === "logs" && (
          <LogsTab serviceId={service.id} serviceName={service.displayName} />
        )}
        {tab === "variables" && (
          <EnvVarsTab
            serviceId={service.id}
            initialStrategy={
              service.envChangeStrategy as ServiceEnvChangeStrategy
            }
            environments={environments}
            defaultEnvironmentId={service.productionEnvironmentId}
          />
        )}
        {tab === "domains" && (
          <DomainsTab
            serviceId={service.id}
            slug={service.slug}
            port={service.port}
            networkScope={service.networkScope}
            hostname={service.hostname}
            customDomain={service.customDomain}
            customDomainStatus={service.customDomainStatus}
          />
        )}
        {tab === "settings" && <ServiceSettingsTab service={service} />}
      </div>
    </div>
  );
}

// Mirrors POST /api/services/:id/deploy preconditions. imageRef is NOT
// checked: the orchestrator builds the image before applying.
function resolveDeployBlockReason(s: Service): string | null {
  if (s.deletedAt) return "Service is deleted; restore it to deploy";
  // Upload-sourced apps build from the stored archive; no repo/installation.
  if (s.sourceKind === SOURCE_KIND.UPLOAD) return null;
  if (!s.repoFullName) return "Service has no repository connected";
  if (!s.installationId) return "GitHub App installation is missing";
  return null;
}
