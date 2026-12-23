import { Boxes } from "lucide-react";
import { headers } from "next/headers";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { SectionHeader } from "@/components/page/section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { Template } from "@/features/projects";
import { listProjectOptions, listTemplates } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { getSessionWithOrg } from "@/lib/auth-client";
import { CreateTemplateDialog } from "./create-template-dialog";
import { InstancesSection } from "./instances-section";
import { TemplateCard } from "./template-card";

export default async function TemplatesPage() {
  const reqHeaders = await headers();
  const [
    { data: templates, error: tmplErr },
    { data: projects },
    { organization },
  ] = await Promise.all([
    listTemplates({ headers: reqHeaders }),
    listProjectOptions({ headers: reqHeaders }),
    getSessionWithOrg(reqHeaders),
  ]);

  if (tmplErr) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <PageHeader
          icon={Boxes}
          title="Templates"
          description="Pre-packaged services you can install into a project environment."
        />
        <Alert variant="destructive">
          <AlertDescription>{extractApiError(tmplErr)}</AlertDescription>
        </Alert>
      </div>
    );
  }

  const list = templates ?? [];
  const projectList = projects ?? [];
  const orgId = organization?.id ?? null;

  const owned = orgId ? list.filter((t) => t.organizationId === orgId) : [];
  const catalog = orgId ? list.filter((t) => t.organizationId !== orgId) : list;
  const groups = groupByCategory(catalog);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      <PageHeader
        icon={Boxes}
        title="Templates"
        description="Pre-packaged services you can install into a project environment."
        actions={<CreateTemplateDialog />}
      />

      {owned.length > 0 && (
        <section>
          <SectionHeader title="Your org" count={owned.length} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {owned.map((t) => (
              <TemplateCard key={t.id} template={t} projects={projectList} />
            ))}
          </div>
        </section>
      )}

      {catalog.length === 0 && owned.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="No templates yet"
          description="Built-in templates land here once the seed migration runs, or create your own with the + New template button above."
        />
      ) : (
        <div className="space-y-7">
          {groups.map(([category, items]) => (
            <section key={category}>
              <SectionHeader title={category} count={items.length} />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((t) => (
                  <TemplateCard
                    key={t.id}
                    template={t}
                    projects={projectList}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <InstancesSection projects={projectList} />
    </div>
  );
}

function groupByCategory(items: Template[]): Array<[string, Template[]]> {
  const map = new Map<string, Template[]>();
  for (const t of items) {
    const key = t.category || "other";
    const arr = map.get(key) ?? [];
    arr.push(t);
    map.set(key, arr);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
}
