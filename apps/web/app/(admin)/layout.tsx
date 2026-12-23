import { PLATFORM_ADMIN_ROLE } from "@aliturki/stackberth-common/constants";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { getSessionWithOrg } from "@/lib/auth-client";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const reqHeaders = await headers();
  const { session } = await getSessionWithOrg(reqHeaders);
  if (!session) redirect("/sign-in");
  // Non-admins hit notFound (returns 404) rather than a 403. Discourages
  // probing: the route silently does not exist from a non-admin's view.
  if (session.user.role !== PLATFORM_ADMIN_ROLE) notFound();

  return (
    <div className="bg-background flex h-full">
      <AdminSidebar />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-6">
        {children}
      </main>
    </div>
  );
}
