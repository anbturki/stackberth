// Read-only: writes stay inside Better Auth.
import { eq } from "drizzle-orm";
import { getDb } from "../client";
import { user } from "../schema/auth";

export type UserIdentityRow = {
  id: string;
  email: string;
  name: string;
  role: string | null;
};

export const usersRepository = {
  async getById(id: string): Promise<UserIdentityRow | null> {
    const db = getDb();
    const [row] = await db
      .select({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      })
      .from(user)
      .where(eq(user.id, id))
      .limit(1);
    return row ?? null;
  },
};
