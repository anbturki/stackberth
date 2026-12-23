import { Boxes } from "lucide-react";
import { headers } from "next/headers";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState } from "@/components/page/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type ListProjectOptions,
  type ListTemplateInstances,
  listTemplateInstances,
} from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { DeleteInstanceButton } from "./delete-instance-button";

type ProjectRow = NonNullable<ListProjectOptions>[number];
type InstanceRow = NonNullable<ListTemplateInstances>[number];

async function loadAllInstances(
  projects: ProjectRow[],
): Promise<{ project: ProjectRow; instance: InstanceRow }[]> {
  const reqHeaders = await headers();
  const results: { project: ProjectRow; instance: InstanceRow }[] = [];
  for (const project of projects) {
    const { data } = await listTemplateInstances(
      { projectId: project.id },
      { headers: reqHeaders },
    );
    for (const instance of data ?? []) {
      results.push({ project, instance });
    }
  }
  return results;
}

export async function InstancesSection({
  projects,
}: {
  projects: ProjectRow[];
}) {
  const rows = await loadAllInstances(projects);

  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-lg">Installed instances</h2>
      {rows.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="No instances yet"
          description="Pick a template above and click Install."
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Slug</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ project, instance }) => (
                <TableRow key={instance.id}>
                  <TableCell className="font-medium">{instance.slug}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {project.slug}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={instance.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {formatDateTime(instance.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <DeleteInstanceButton
                      id={instance.id}
                      slug={instance.slug}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
