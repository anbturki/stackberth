"use client";

import type {
  Environment,
  ServiceEnvChangeStrategy,
  ServiceEnvVar,
} from "@aliturki/stackberth-common/schemas";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  type EnvVarRow,
  EnvVarsEditor,
  type PutBody,
} from "@/features/env-vars";
import { useUrlState } from "@/hooks/use-url-state";
import { useEnvVarsQuery, usePutEnvVars } from "../hooks/use-env-vars";
import { EnvChangeStrategyCard } from "./env-change-strategy-card";
import { EnvVarsBulkPaste } from "./env-vars-bulk-paste";

export function EnvVarsTab({
  serviceId,
  initialStrategy,
  environments,
  defaultEnvironmentId,
}: {
  serviceId: string;
  initialStrategy: ServiceEnvChangeStrategy;
  environments: Environment[];
  defaultEnvironmentId: string | null;
}) {
  const fallbackEnvId =
    defaultEnvironmentId ??
    environments.find((e) => e.isProduction)?.id ??
    environments[0]?.id ??
    "";
  const [selectedEnvId] = useUrlState<string>({
    param: "env",
    defaultValue: fallbackEnvId,
  });
  const activeEnvId =
    environments.find((e) => e.id === selectedEnvId)?.id ?? fallbackEnvId;
  const activeEnv = environments.find((e) => e.id === activeEnvId) ?? null;

  return (
    <div className="space-y-6">
      {environments.length > 1 && activeEnv ? (
        <p className="text-muted-foreground text-[11.5px]">
          Editing variables for env{" "}
          <span className="font-mono font-semibold">{activeEnv.slug}</span>.
          Switch via the env picker in the sidebar.
        </p>
      ) : null}
      <EnvChangeStrategyCard
        serviceId={serviceId}
        initialStrategy={initialStrategy}
      />
      <ServiceEnvVarsPane
        serviceId={serviceId}
        environmentId={activeEnvId || undefined}
      />
    </div>
  );
}

function ServiceEnvVarsPane({
  serviceId,
  environmentId,
}: {
  serviceId: string;
  environmentId: string | undefined;
}) {
  const [reveal, setReveal] = useState(false);
  const query = useEnvVarsQuery(serviceId, reveal, environmentId);
  const putMutation = usePutEnvVars(serviceId);

  useEffect(() => {
    if (query.error) toast.error(query.error.message);
  }, [query.error]);

  const rows: EnvVarRow[] | undefined = query.data?.map((r: ServiceEnvVar) => ({
    id: r.id,
    key: r.key,
    value: r.value,
    isSecret: r.isSecret,
    scope: r.scope,
    source: r.source,
  }));

  return (
    <EnvVarsEditor
      title="Variables"
      rows={rows}
      isPending={query.isPending}
      isSaving={putMutation.isPending}
      reveal={reveal}
      onReveal={() => setReveal(true)}
      emptyMessage="No environment variables set."
      onPut={async (body: PutBody) => {
        await new Promise<void>((resolve, reject) => {
          putMutation.mutate(
            { ...body, environmentId },
            {
              onSuccess: () => resolve(),
              onError: (e) => reject(e),
            },
          );
        });
      }}
      renderBulkPaste={(close) => (
        <EnvVarsBulkPaste
          serviceId={serviceId}
          environmentId={environmentId}
          onApplied={close}
        />
      )}
    />
  );
}
