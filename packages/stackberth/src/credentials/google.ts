import { z } from "zod";
import type { IntegrationSettings } from "../settings.js";
import { ACCEPTED, type Checker, notChecked, refused } from "./checker.js";
import { parseJson, unexpectedAnswer } from "./provider-request.js";

const PROVIDER = "Google";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const WRONG_CLIENT = "invalid_client";
const WRONG_CODE = "invalid_grant";
const errorSchema = z.object({ error: z.string() });

export const checkGoogle: Checker<IntegrationSettings["google"]> = async (
  { clientId, clientSecret },
  request,
) => {
  // Google checks the client before the code, so a code that cannot exist
  // tells whether the client is right without anyone signing in.
  const answer = await request(PROVIDER, TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: "none",
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: "http://localhost",
    }).toString(),
  });
  const error = errorSchema.safeParse(parseJson(answer.body)).data?.error;
  if (error === WRONG_CLIENT) {
    return [
      refused(
        "clientSecret",
        "Google did not accept this client ID and secret.",
      ),
    ];
  }
  if (error !== WRONG_CODE) throw unexpectedAnswer(PROVIDER, answer);
  return [
    ACCEPTED,
    notChecked(
      "Whether Google has the redirect address of your console. That shows with the first Google sign-in.",
    ),
  ];
};
