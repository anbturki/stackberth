import type { PlatformRole } from "@aliturki/stackberth-common/constants";
import { authClient } from "@/lib/auth-client";

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: string | null;
  emailVerified: boolean;
  banned?: boolean | null;
  createdAt: string;
};

export const adminUsersKeys = {
  all: ["admin-users"] as const,
  list: () => ["admin-users", "list"] as const,
};

export const adminUsersApi = {
  async list(): Promise<AdminUser[]> {
    const { data, error } = await authClient.admin.listUsers({
      query: { limit: 500 },
    });
    if (error) throw new Error(error.message ?? "failed to list users");
    // Map explicitly: over HTTP `createdAt` is a JSON string though the client
    // type says Date, so normalize via `new Date(...)`.
    const users: AdminUser[] = (data?.users ?? []).map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role ?? null,
      emailVerified: u.emailVerified,
      banned: u.banned ?? null,
      createdAt: new Date(u.createdAt).toISOString(),
    }));
    return users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async setRole(userId: string, role: PlatformRole): Promise<void> {
    const { error } = await authClient.admin.setRole({ userId, role });
    if (error) throw new Error(error.message ?? "failed to update role");
  },
};
