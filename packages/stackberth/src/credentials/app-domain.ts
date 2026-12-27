import { z } from "zod";
import type { IntegrationSettings } from "../settings.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { CLOUDFLARE, getFromCloudflare, resultOf } from "./cloudflare-api.js";
import { unexpectedAnswer } from "./provider-request.js";

const UNKNOWN_TOKEN_STATUSES = [400, 401];
const zoneSchema = z.object({ name: z.string() });

export const checkAppDomain: Checker<IntegrationSettings["appDomain"]> = async (
  { zone, zoneId, apiToken },
  request,
) => {
  const read = (path: string) =>
    getFromCloudflare(request, `/zones/${zoneId}${path}`, apiToken);
  const [details, records] = await Promise.all([
    read(""),
    read("/dns_records?per_page=1"),
  ]);

  if (UNKNOWN_TOKEN_STATUSES.includes(details.status)) {
    return [refused("apiToken", "Cloudflare did not accept this token.")];
  }
  if (details.status === 403) {
    return [
      refused(
        "apiToken",
        "Cloudflare did not let this token read the zone. Check the token, its zone read permission and the zone ID.",
      ),
    ];
  }
  if (details.status === 404) {
    return [refused("zoneId", "Cloudflare has no zone with this ID.")];
  }
  const found = resultOf(details, zoneSchema);
  if (!found) throw unexpectedAnswer(CLOUDFLARE, details);
  if (zone !== found.name && !zone.endsWith(`.${found.name}`)) {
    return [
      refused("zoneId", `This is the zone of ${found.name}, not of ${zone}.`),
    ];
  }
  if (records.status === 403) {
    return [
      refused(
        "apiToken",
        "This token cannot see the DNS records of the zone. Give it permission to edit DNS.",
      ),
    ];
  }
  if (records.status !== 200) throw unexpectedAnswer(CLOUDFLARE, records);
  return [
    notChecked(
      "Whether the Cloudflare token may change DNS records. It can read them.",
    ),
  ];
};
