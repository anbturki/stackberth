import { z } from "zod";

// Better Auth's organizations plugin owns the actual Org + Membership tables.
// We just propagate OrgId through our types and validate org-scoped inputs.
export const orgIdSchema = z.string().min(1);
export type OrgId = z.infer<typeof orgIdSchema>;

export const providerIdSchema = z.string().min(1);
export type ProviderId = z.infer<typeof providerIdSchema>;
