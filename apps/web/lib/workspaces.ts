import { cache } from "react";
import { getWorkspaces } from "@/lib/api-client";

export interface WorkspaceOption {
  organizationId: string;
  name: string;
  slug: string;
  active: boolean;
}

// Server-side fetch of the caller's workspaces in the current tenant, for the
// top-nav switcher. cache() dedupes it across the two layouts that mount the
// nav within a single render. Failures collapse to an empty list so a switcher
// fetch never blocks page render (the switcher just hides).
export const getNavWorkspaces = cache(
  async (reqHeaders: Headers): Promise<WorkspaceOption[]> => {
    const { data, error } = await getWorkspaces({ headers: reqHeaders });
    if (error || !data) return [];
    return data;
  },
);
