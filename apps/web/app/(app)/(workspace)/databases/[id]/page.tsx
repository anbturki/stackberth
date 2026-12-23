import type { ManagedService } from "@aliturki/stackberth-common/schemas";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ResourceDetailView } from "@/features/resources";
import { getManagedService } from "@/lib/api-client";

export default async function DatabaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const reqHeaders = await headers();
  const { id } = await params;

  const { data, error } = await getManagedService(id, { headers: reqHeaders });
  if (error || !data || !("id" in data)) notFound();

  return (
    <ResourceDetailView
      resource={data as unknown as ManagedService}
      back={{ href: "/databases", label: "All databases" }}
    />
  );
}
