"use client";

import {
  PLATFORM_ADMIN_ROLE,
  PLATFORM_USER_ROLE,
} from "@aliturki/stackberth-common/constants";
import { ShieldCheck, User as UserIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/page/empty-state";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth-client";
import { formatRelativeTime } from "@/lib/format";
import type { AdminUser } from "../api";
import { useAdminUsers, useSetUserRole } from "../hooks/use-admin-users";

export function AdminUsersView() {
  const query = useAdminUsers();
  const setRole = useSetUserRole();
  const { data: session } = useSession();
  const [pending, setPending] = useState<AdminUser | null>(null);

  const users = query.data ?? [];
  const currentUserId = session?.user?.id;
  const target = pending
    ? pending.role === PLATFORM_ADMIN_ROLE
      ? PLATFORM_USER_ROLE
      : PLATFORM_ADMIN_ROLE
    : null;

  if (query.isLoading) {
    return (
      <p className="text-muted-foreground text-[12px]">loading users...</p>
    );
  }
  if (query.isError) {
    return <p className="text-destructive text-[12px]">failed to load users</p>;
  }
  if (users.length === 0) {
    return (
      <EmptyState
        icon={UserIcon}
        title="No users"
        description="Users appear here once they sign in."
      />
    );
  }

  return (
    <>
      <div className="bg-card overflow-hidden rounded-lg border">
        {users.map((u) => {
          const isAdmin = u.role === PLATFORM_ADMIN_ROLE;
          const isSelf = u.id === currentUserId;
          return (
            <div
              key={u.id}
              className="border-border/60 flex items-center gap-3 border-b px-3.5 py-2.5 last:border-b-0"
            >
              <div
                className={
                  isAdmin
                    ? "bg-[var(--warn-bg)] text-[var(--warn)] flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                    : "bg-secondary text-muted-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                }
              >
                {isAdmin ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <UserIcon className="h-3.5 w-3.5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="truncate">{u.email}</span>
                  <RolePill isAdmin={isAdmin} />
                  {!u.emailVerified && (
                    <span className="text-muted-foreground bg-secondary border-border inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px]">
                      unverified
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground mt-0.5 truncate text-[11.5px]">
                  {u.name ? `${u.name} - ` : ""}created{" "}
                  {formatRelativeTime(u.createdAt)}
                </p>
              </div>
              <Button
                variant={isAdmin ? "ghost" : "outline"}
                size="sm"
                className="h-7 shrink-0"
                disabled={isSelf || setRole.isPending}
                title={isSelf ? "You can't change your own role" : undefined}
                onClick={() => setPending(u)}
              >
                {isAdmin ? "Revoke admin" : "Make admin"}
              </Button>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          target === PLATFORM_ADMIN_ROLE ? "Grant admin?" : "Revoke admin?"
        }
        description={
          target === PLATFORM_ADMIN_ROLE
            ? `${pending?.email} will get full platform-admin access.`
            : `${pending?.email} will lose platform-admin access and become a regular user.`
        }
        confirmLabel={target === PLATFORM_ADMIN_ROLE ? "Make admin" : "Revoke"}
        variant={target === PLATFORM_ADMIN_ROLE ? "default" : "destructive"}
        pending={setRole.isPending}
        onConfirm={() => {
          if (!pending || !target) return;
          const email = pending.email;
          setRole.mutate(
            { userId: pending.id, role: target },
            {
              onSuccess: () =>
                toast.success(
                  target === PLATFORM_ADMIN_ROLE
                    ? `${email} is now an admin`
                    : `${email} is now a regular user`,
                ),
              onError: (err) =>
                toast.error(
                  err instanceof Error ? err.message : "failed to update role",
                ),
            },
          );
          setPending(null);
        }}
      />
    </>
  );
}

function RolePill({ isAdmin }: { isAdmin: boolean }) {
  return (
    <span
      className={
        isAdmin
          ? "bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn)]/30 inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px] font-medium"
          : "text-muted-foreground bg-secondary border-border inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px] font-medium"
      }
    >
      {isAdmin ? "admin" : "user"}
    </span>
  );
}
