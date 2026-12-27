import { z } from "zod";
import {
  type ProviderAnswer,
  type ProviderRequest,
  parseJson,
} from "./provider-request.js";

export const CLOUDFLARE = "Cloudflare";
const API = "https://api.cloudflare.com/client/v4";

export function getFromCloudflare(
  request: ProviderRequest,
  path: string,
  apiToken: string,
): Promise<ProviderAnswer> {
  return request(CLOUDFLARE, `${API}${path}`, {
    headers: { authorization: `Bearer ${apiToken}` },
  });
}

const envelopeSchema = z.object({ result: z.unknown() });

export function resultOf<T extends z.ZodType>(
  answer: ProviderAnswer,
  schema: T,
) {
  const envelope = envelopeSchema.safeParse(parseJson(answer.body)).data;
  return schema.safeParse(envelope?.result).data;
}
