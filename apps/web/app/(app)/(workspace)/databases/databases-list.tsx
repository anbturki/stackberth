import type { ManagedService } from "@aliturki/stackberth-common/schemas";
import { DatabaseRow } from "./database-row";

// The org-scoped list endpoint enriches each managed service with its owning
// project's slug + display name for the grouping chip.
export type DatabaseListItem = ManagedService & {
  projectSlug: string;
  projectDisplayName: string;
};

export function DatabasesList({
  databases,
}: {
  databases: DatabaseListItem[];
}) {
  return (
    <div className="bg-card flex flex-col border">
      {databases.map((db) => (
        <DatabaseRow key={db.id} database={db} />
      ))}
    </div>
  );
}
