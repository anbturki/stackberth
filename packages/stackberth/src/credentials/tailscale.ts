import { z } from "zod";
import type { IntegrationSettings } from "../settings.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { parseJson, unexpectedAnswer } from "./provider-request.js";

const PROVIDER = "Tailscale";
const API = "https://api.tailscale.com/api/v2";
const REFUSED_STATUSES = [400, 401, 403];
const NEEDED_ACCESS = [
  { path: "keys", name: "auth keys" },
  { path: "acl", name: "the policy file" },
];
const tokenSchema = z.object({ access_token: z.string() });

export const checkTailscale: Checker<IntegrationSettings["tailscale"]> = async (
  { oauthClientId, oauthClientSecret, tailnet },
  request,
) => {
  const authKey = notChecked(
    "The Tailscale auth key and DNS name. Tailscale can only test an auth key by adding a device.",
  );
  const signIn = await request(PROVIDER, `${API}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: oauthClientId,
      client_secret: oauthClientSecret,
    }).toString(),
  });
  if (REFUSED_STATUSES.includes(signIn.status)) {
    return [
      refused(
        "oauthClientSecret",
        "Tailscale did not accept this OAuth client ID and secret.",
      ),
      authKey,
    ];
  }
  const token = tokenSchema.safeParse(parseJson(signIn.body)).data;
  if (!token) throw unexpectedAnswer(PROVIDER, signIn);

  const base = `${API}/tailnet/${encodeURIComponent(tailnet)}`;
  const answers = await Promise.all(
    NEEDED_ACCESS.map(async ({ path, name }) => {
      const answer = await request(PROVIDER, `${base}/${path}`, {
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      return { name, answer };
    }),
  );
  if (answers.some(({ answer }) => answer.status === 404)) {
    return [
      refused("tailnet", "Tailscale did not find this tailnet."),
      authKey,
    ];
  }
  const denied = answers.find(({ answer }) =>
    REFUSED_STATUSES.includes(answer.status),
  );
  if (denied) {
    return [
      refused(
        "oauthClientId",
        `Tailscale did not let this OAuth client use ${denied.name} of the tailnet. Check its access and the tailnet name.`,
      ),
      authKey,
    ];
  }
  const strange = answers.find(({ answer }) => answer.status !== 200);
  if (strange) throw unexpectedAnswer(PROVIDER, strange.answer);
  return [authKey];
};
