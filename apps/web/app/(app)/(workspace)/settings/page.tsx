import { headers } from "next/headers";
import { PageHeader } from "@/components/page-header";
import { ReadOnlyField } from "@/components/read-only-field";
import { getSessionWithOrg } from "@/lib/auth-client";
import { getNavWorkspaces } from "@/lib/workspaces";

export default async function SettingsPage() {
  const reqHeaders = await headers();
  const [{ session }, workspaces] = await Promise.all([
    getSessionWithOrg(reqHeaders),
    getNavWorkspaces(reqHeaders),
  ]);
  const activeWorkspace = workspaces.find((w) => w.active) ?? null;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Settings" description="Your account and workspace." />
      <dl className="border-border mt-4 grid gap-4 border p-4">
        <ReadOnlyField label="Name" value={session?.user.name || "-"} />
        <ReadOnlyField label="Email" value={session?.user.email || "-"} />
        <ReadOnlyField
          label="Active workspace"
          value={activeWorkspace?.name ?? "-"}
        />
      </dl>
    </div>
  );
}
