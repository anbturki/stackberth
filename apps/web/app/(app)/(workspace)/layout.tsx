import { PLATFORM_ADMIN_ROLE } from "@aliturki/stackberth-common/constants";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { WorkspaceTopNav } from "@/components/layout/workspace-top-nav";
import { getSessionWithOrg } from "@/lib/auth-client";
import { getNavWorkspaces } from "@/lib/workspaces";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const reqHeaders = await headers();
  const [{ session }, workspaces] = await Promise.all([
    getSessionWithOrg(reqHeaders),
    getNavWorkspaces(reqHeaders),
  ]);
  const isPlatformAdmin = session?.user.role === PLATFORM_ADMIN_ROLE;
  return (
    <div className="bg-background flex min-h-0 flex-1 flex-col">
      <WorkspaceTopNav
        user={{
          name: session?.user.name ?? null,
          email: session?.user.email ?? "",
        }}
        isPlatformAdmin={!!isPlatformAdmin}
        workspaces={workspaces}
      />
      <main className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        {children}
      </main>
    </div>
  );
}
