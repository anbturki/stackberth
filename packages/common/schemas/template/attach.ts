import { z } from "zod";
import { TEMPLATE_ATTACH_TARGET_KIND } from "./shared";

export const templateAttachTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(TEMPLATE_ATTACH_TARGET_KIND.SERVICE),
    id: z.string(),
  }),
  z.object({
    kind: z.literal(TEMPLATE_ATTACH_TARGET_KIND.TEMPLATE_INSTANCE),
    id: z.string(),
  }),
]);
export type TemplateAttachTarget = z.infer<typeof templateAttachTargetSchema>;
