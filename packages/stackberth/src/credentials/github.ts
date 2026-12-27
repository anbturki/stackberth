import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import { z } from "zod";
import type { IntegrationSettings } from "../settings.js";
import { ACCEPTED, type Checker, notChecked, refused } from "./checker.js";
import {
  type ProviderRequest,
  parseJson,
  unexpectedAnswer,
} from "./provider-request.js";

type GithubSettings = IntegrationSettings["github"];

const PROVIDER = "GitHub";
const API = "https://api.github.com";
const ACCEPT = "application/vnd.github+json";
const CLOCK_DRIFT_SECONDS = 60;
const TOKEN_LIFETIME_SECONDS = 300;
const appSchema = z.object({
  slug: z.string().optional(),
  client_id: z.string().optional(),
});

function readRsaKey(pem: string): KeyObject | null {
  try {
    const key = createPrivateKey(pem);
    return key.asymmetricKeyType === "rsa" ? key : null;
  } catch {
    return null;
  }
}

function appToken(appId: string, key: KeyObject): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (part: object) =>
    Buffer.from(JSON.stringify(part)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT" });
  const claims = encode({
    iat: now - CLOCK_DRIFT_SECONDS,
    exp: now + TOKEN_LIFETIME_SECONDS,
    iss: appId,
  });
  const content = `${header}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(content), key);
  return `${content}.${signature.toString("base64url")}`;
}

async function checkApp(settings: GithubSettings, request: ProviderRequest) {
  const { appId, slug, clientId } = settings;
  const key = readRsaKey(settings.privateKey);
  if (!key) {
    return refused("privateKey", "This is not a private key GitHub made.");
  }
  const answer = await request(PROVIDER, `${API}/app`, {
    headers: {
      accept: ACCEPT,
      authorization: `Bearer ${appToken(appId, key)}`,
    },
  });
  if (answer.status === 404) {
    return refused("appId", "GitHub has no App with this ID.");
  }
  if (answer.status === 401) {
    return refused(
      "privateKey",
      "GitHub did not accept this key for the App ID. If both are right, check the clock of this machine.",
    );
  }
  const app = appSchema.safeParse(parseJson(answer.body)).data;
  if (answer.status !== 200 || !app) throw unexpectedAnswer(PROVIDER, answer);
  if (app.slug && app.slug !== slug) {
    return refused("slug", `GitHub calls this App ${app.slug}.`);
  }
  if (app.client_id && app.client_id !== clientId) {
    return refused("clientId", "This client ID belongs to another App.");
  }
  return ACCEPTED;
}

async function checkClient(settings: GithubSettings, request: ProviderRequest) {
  const { clientId, clientSecret } = settings;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  // GitHub checks the client before the token, so a token that cannot exist is
  // answered with "not found" when the client is right.
  const answer = await request(
    PROVIDER,
    `${API}/applications/${encodeURIComponent(clientId)}/token`,
    {
      method: "POST",
      headers: { accept: ACCEPT, authorization: `Basic ${basic}` },
      body: JSON.stringify({ access_token: "none" }),
    },
  );
  if (answer.status === 401) {
    return refused(
      "clientSecret",
      "GitHub did not accept this client ID and secret.",
    );
  }
  if (answer.status === 404 || answer.status === 422) return ACCEPTED;
  throw unexpectedAnswer(PROVIDER, answer);
}

export const checkGithub: Checker<GithubSettings> = async (
  settings,
  request,
) => [
  ...(await Promise.all([
    checkApp(settings, request),
    checkClient(settings, request),
  ])),
  notChecked("The GitHub webhook secret. GitHub does not show it to anyone."),
];
