import { PLATFORM_ADMIN_ROLE } from "@aliturki/stackberth-common/constants";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { WorkspaceTopNav } from "@/components/layout/workspace-top-nav";
import { getSessionWithOrg } from "@/lib/auth-client";
import { getNavWorkspaces } from "@/lib/workspaces";

// Only the global toolbar lives here. The project rail + centered container
// are in the (rail) group, so a full-bleed view like /source can opt out of
// them by sitting outside that group.
export default async function ProjectLayout({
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
      {children}
    </div>
  );
}
