import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "../client";
import {
  type HostClusterAddonInsert,
  type HostClusterAddonRow,
  hostClusterAddon,
} from "../schema/host-cluster-addons";

export type { HostClusterAddonRow };

export type CreateHostClusterAddonRow = Pick<
  HostClusterAddonInsert,
  | "hostClusterId"
  | "kind"
  | "helmReleaseName"
  | "helmReleaseLabel"
  | "namespace"
  | "chartRepo"
  | "chartName"
  | "chartVersion"
  | "valuesJson"
> &
  Partial<Pick<HostClusterAddonInsert, "state" | "installedAt">>;

export type UpdateHostClusterAddonStateInput = {
  id: string;
  state: HostClusterAddonRow["state"];
  activeJobName?: string | null;
  errorMessage?: string | null;
  installedAt?: Date | null;
};

type AddonUpdateSet = Partial<
  Pick<
    HostClusterAddonInsert,
    "state" | "activeJobName" | "errorMessage" | "installedAt" | "updatedAt"
  >
>;

export const hostClusterAddonsRepository = {
  async create(input: CreateHostClusterAddonRow): Promise<HostClusterAddonRow> {
    const db = getDb();
    const [row] = await db.insert(hostClusterAddon).values(input).returning();
    if (!row) throw new Error("insert returned no row");
    return row;
  },

  async getById(id: string): Promise<HostClusterAddonRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(hostClusterAddon)
      .where(
        and(eq(hostClusterAddon.id, id), isNull(hostClusterAddon.deletedAt)),
      )
      .limit(1);
    return row ?? null;
  },

  async getByClusterAndKind(input: {
    hostClusterId: string;
    kind: HostClusterAddonRow["kind"];
  }): Promise<HostClusterAddonRow | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(hostClusterAddon)
      .where(
        and(
          eq(hostClusterAddon.hostClusterId, input.hostClusterId),
          eq(hostClusterAddon.kind, input.kind),
          isNull(hostClusterAddon.deletedAt),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listByCluster(hostClusterId: string): Promise<HostClusterAddonRow[]> {
    const db = getDb();
    return db
      .select()
      .from(hostClusterAddon)
      .where(
        and(
          eq(hostClusterAddon.hostClusterId, hostClusterId),
          isNull(hostClusterAddon.deletedAt),
        ),
      )
      .orderBy(desc(hostClusterAddon.createdAt));
  },

  async updateState(
    input: UpdateHostClusterAddonStateInput,
  ): Promise<HostClusterAddonRow | null> {
    const db = getDb();
    const set: AddonUpdateSet = {
      state: input.state,
      updatedAt: new Date(),
    };
    if (input.activeJobName !== undefined)
      set.activeJobName = input.activeJobName;
    if (input.errorMessage !== undefined) set.errorMessage = input.errorMessage;
    if (input.installedAt !== undefined) set.installedAt = input.installedAt;
    const [row] = await db
      .update(hostClusterAddon)
      .set(set)
      .where(
        and(
          eq(hostClusterAddon.id, input.id),
          isNull(hostClusterAddon.deletedAt),
        ),
      )
      .returning();
    return row ?? null;
  },

  async softDelete(id: string): Promise<boolean> {
    const db = getDb();
    const [row] = await db
      .update(hostClusterAddon)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(hostClusterAddon.id, id), isNull(hostClusterAddon.deletedAt)),
      )
      .returning({ id: hostClusterAddon.id });
    return !!row;
  },
};
