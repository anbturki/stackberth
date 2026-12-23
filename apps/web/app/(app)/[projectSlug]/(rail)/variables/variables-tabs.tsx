"use client";

import type { Environment } from "@aliturki/stackberth-common/schemas";
import { useState } from "react";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/url-tabs";
import {
  type EnvVarRow,
  EnvVarsEditor,
  useBulkPasteEnvironmentEnvVars,
  useBulkPasteProjectEnvVars,
  useEnvironmentEnvVarsQuery,
  useProjectEnvVarsQuery,
  usePutEnvironmentEnvVars,
  usePutProjectEnvVars,
} from "@/features/env-vars";

const PROJECT_TAB = "project";

export function VariablesTabs({
  projectId,
  environments,
}: {
  projectId: string;
  environments: Environment[];
}) {
  const tabValues = [
    PROJECT_TAB,
    ...environments.map((e) => `env:${e.slug}`),
  ] as const;

  return (
    <UrlTabs param="scope" defaultValue={PROJECT_TAB} values={tabValues}>
      <TabsList>
        <TabsTrigger value={PROJECT_TAB}>Project (shared)</TabsTrigger>
        {environments.map((env) => (
          <TabsTrigger key={env.id} value={`env:${env.slug}`}>
            {env.displayName}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value={PROJECT_TAB} className="pt-4">
        <p className="text-muted-foreground mb-3 text-[12px]">
          Project-scope variables apply to every environment and every service
          in this project. Override per-environment or per-service below.
        </p>
        <ProjectVarsPane projectId={projectId} />
      </TabsContent>

      {environments.map((env) => (
        <TabsContent key={env.id} value={`env:${env.slug}`} className="pt-4">
          <p className="text-muted-foreground mb-3 text-[12px]">
            Environment-scope variables apply to every service in{" "}
            <span className="font-mono font-semibold">{env.slug}</span>.
            Override project-scope; can be overridden by individual services.
          </p>
          <EnvVarsPane environmentId={env.id} />
        </TabsContent>
      ))}
    </UrlTabs>
  );
}

function ProjectVarsPane({ projectId }: { projectId: string }) {
  const [reveal, setReveal] = useState(false);
  const query = useProjectEnvVarsQuery(projectId, reveal);
  const putMutation = usePutProjectEnvVars(projectId);
  const bulkMutation = useBulkPasteProjectEnvVars(projectId);

  const rows: EnvVarRow[] | undefined = query.data?.map((r) => ({
    id: r.id,
    key: r.key,
    value: r.value,
    isSecret: r.isSecret,
    scope: r.scope,
    source: r.source,
  }));

  return (
    <EnvVarsEditor
      title="Project variables"
      rows={rows}
      isPending={query.isPending}
      isSaving={putMutation.isPending}
      reveal={reveal}
      onReveal={() => setReveal(true)}
      onPut={async (body) => {
        await putMutation.mutateAsync(body);
      }}
      onBulkPaste={async (body) => {
        const res = (await bulkMutation.mutateAsync(body)) as {
          added: string[];
          updated: string[];
          unchanged: string[];
        };
        return res;
      }}
    />
  );
}

function EnvVarsPane({ environmentId }: { environmentId: string }) {
  const [reveal, setReveal] = useState(false);
  const query = useEnvironmentEnvVarsQuery(environmentId, reveal);
  const putMutation = usePutEnvironmentEnvVars(environmentId);
  const bulkMutation = useBulkPasteEnvironmentEnvVars(environmentId);

  const rows: EnvVarRow[] | undefined = query.data?.map((r) => ({
    id: r.id,
    key: r.key,
    value: r.value,
    isSecret: r.isSecret,
    scope: r.scope,
    source: r.source,
  }));

  return (
    <EnvVarsEditor
      title="Environment variables"
      rows={rows}
      isPending={query.isPending}
      isSaving={putMutation.isPending}
      reveal={reveal}
      onReveal={() => setReveal(true)}
      onPut={async (body) => {
        await putMutation.mutateAsync(body);
      }}
      onBulkPaste={async (body) => {
        const res = (await bulkMutation.mutateAsync(body)) as {
          added: string[];
          updated: string[];
          unchanged: string[];
        };
        return res;
      }}
    />
  );
}
