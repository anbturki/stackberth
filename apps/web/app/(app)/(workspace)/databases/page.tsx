import { Database } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { Button } from "@/components/ui/button";
import { listManagedServices } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { type DatabaseListItem, DatabasesList } from "./databases-list";

export default async function DatabasesPage() {
  const reqHeaders = await headers();

  const { data, error } = await listManagedServices(
    {},
    { headers: reqHeaders },
  );
  const databases = (Array.isArray(data)
    ? data
    : []) as unknown as DatabaseListItem[];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            Databases
            {databases.length > 0 && (
              <span className="bg-secondary text-muted-foreground rounded-full border px-2 font-mono text-[12px] font-medium">
                {databases.length}
              </span>
            )}
          </span>
        }
        actions={
          <Button asChild size="sm">
            <Link href="/new/database">
              <Database className="size-3.5" />
              New database
            </Link>
          </Button>
        }
      />
      {error ? (
        <p className="text-destructive text-sm">
          failed to load databases: {extractApiError(error)}
        </p>
      ) : databases.length === 0 ? (
        <EmptyState
          icon={Database}
          title="No databases yet"
          description="Provision a managed PostgreSQL database as a standalone service."
        />
      ) : (
        <DatabasesList databases={databases} />
      )}
    </div>
  );
}
