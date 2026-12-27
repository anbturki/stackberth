import { z } from "zod";
import type { MailSettingsOf } from "../settings.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { CLOUDFLARE, getFromCloudflare, resultOf } from "./cloudflare-api.js";
import { type ProviderAnswer, unexpectedAnswer } from "./provider-request.js";

const ACTIVE = "active";
const REFUSED_STATUSES = [400, 401, 403];
const tokenSchema = z.object({ status: z.string() });

const isRefused = ({ status }: ProviderAnswer) =>
  REFUSED_STATUSES.includes(status);

export const checkCloudflareEmail: Checker<
  MailSettingsOf<"cloudflare">
> = async ({ accountId, apiToken }, request) => {
  const verify = (owner: string) =>
    getFromCloudflare(request, `${owner}/tokens/verify`, apiToken);

  // A token belongs to a person or to an account, and each has its own check.
  const personal = await verify("/user");
  const answer = isRefused(personal)
    ? await verify(`/accounts/${accountId}`)
    : personal;
  if (isRefused(answer)) {
    return [refused("apiToken", "Cloudflare did not accept this token.")];
  }
  const token = resultOf(answer, tokenSchema);
  if (!token) throw unexpectedAnswer(CLOUDFLARE, answer);
  if (token.status !== ACTIVE) {
    return [refused("apiToken", "This token has expired or is turned off.")];
  }
  return [
    notChecked(
      "Whether this Cloudflare token may send email from your address and account. That shows with the first email.",
    ),
  ];
};
