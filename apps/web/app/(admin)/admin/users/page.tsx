import { Users } from "lucide-react";
import { PageHeader } from "@/components/page/page-header";
import { AdminUsersView } from "@/features/admin-users";

export default function AdminUsersPage() {
  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={Users}
        title="Users"
        description="Everyone who can sign in to the platform. Grant or revoke admin access."
      />
      <AdminUsersView />
    </div>
  );
}
