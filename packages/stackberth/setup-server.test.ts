import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openInstallation } from "./src/installation";
import { type CheckReport, INTEGRATIONS } from "./src/settings";
import { type SetupServer, startSetupServer } from "./src/setup-server";

let directory: string;
let server: SetupServer;
let origin: string;
let provider: Bun.Server<undefined>;
let asked: string[] = [];

const MADE_UP_SECRET = "made-up-secret";
const BUCKETS = {
  accessKeyId: "made-up-id",
  secretAccessKey: MADE_UP_SECRET,
  registryBucket: "images",
  sourceBucket: "source",
};
const KEEP = Object.fromEntries(
  INTEGRATIONS.map((name) => [name, { change: "keep" }]),
);

function answerAsProvider(request: Request): Response {
  const { pathname } = new URL(request.url);
  asked.push(pathname);
  if (pathname.startsWith("/moved/")) {
    return Response.redirect(new URL("/followed", request.url).href, 307);
  }
  const isSignedFor = (region: string) =>
    request.headers.get("authorization")?.includes(`/${region}/s3/`);
  if (pathname.startsWith("/storage/") && !isSignedFor("eu-west-1")) {
    return new Response(
      "<Error><Code>AuthorizationHeaderMalformed</Code><Region>eu-west-1</Region></Error>",
      { status: 400 },
    );
  }
  if (pathname.startsWith("/storage/")) {
    return new Response("<ListBucketResult></ListBucketResult>");
  }
  return Response.json({ message: MADE_UP_SECRET }, { status: 401 });
}

beforeAll(async () => {
  provider = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: answerAsProvider,
  });
  directory = await mkdtemp(join(tmpdir(), "stackberth-"));
  server = await startSetupServer({
    installation: openInstallation(directory),
    version: "0.0.0",
    port: 0,
    onEvent: () => undefined,
    send: (url, init) => {
      const { pathname, search } = new URL(url);
      return fetch(new URL(pathname + search, provider.url), init);
    },
  });
  origin = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  server.close();
  await provider.stop(true);
  await rm(directory, { recursive: true, force: true });
});

async function openLink(): Promise<string> {
  const response = await fetch(server.url, { redirect: "manual" });
  return response.headers.get("set-cookie")?.split(";")[0] ?? "";
}

test("only the printed link opens the setup page", async () => {
  const anonymous = await fetch(`${origin}/setup/state`);
  expect(anonymous.status).toBe(401);

  const cookie = await openLink();
  const opened = await fetch(`${origin}/setup/state`, { headers: { cookie } });
  expect(opened.status).toBe(200);
  expect(await opened.json()).toMatchObject({ installed: false });
});

test("other sites cannot use an open setup page", async () => {
  const cookie = await openLink();
  const rebound = await fetch(`${origin}/setup/state`, {
    headers: { cookie, host: "attacker.example" },
  });
  expect(rebound.status).toBe(403);

  for (const route of ["/setup/install", "/setup/check"]) {
    const crossSite = await fetch(`${origin}${route}`, {
      method: "POST",
      headers: { cookie, origin: "https://attacker.example" },
      body: "{}",
    });
    expect(crossSite.status).toBe(403);
  }
});

async function post(route: string, body: object): Promise<Response> {
  const cookie = await openLink();
  return fetch(`${origin}${route}`, {
    method: "POST",
    headers: { cookie, origin },
    body: JSON.stringify(body),
  });
}

async function checkBuilds(endpoint: string): Promise<CheckReport[]> {
  const builds = { change: "set", settings: { ...BUCKETS, endpoint } };
  const response = await post("/setup/check", {
    mail: { change: "keep" },
    integrations: { ...KEEP, builds },
  });
  const body = (await response.json()) as { reports: CheckReport[] };
  return body.reports;
}

test("an install with a refused key saves nothing and keeps the key private", async () => {
  const google = {
    change: "set",
    settings: { clientId: "made-up-id", clientSecret: MADE_UP_SECRET },
  };
  const cloudflare = {
    provider: "cloudflare",
    from: "no-reply@example.com",
    accountId: "0123456789abcdef0123456789abcdef",
    apiToken: MADE_UP_SECRET,
  };
  const response = await post("/setup/install", {
    app: { port: 3600, name: "Ada Cloud", imageSource: "ghcr.io/anbturki" },
    site: {
      placement: "domain",
      domain: "cloud.example.com",
      https: "own-proxy",
    },
    admin: { name: "Ada", email: "ada@example.com" },
    mail: { change: "set", settings: cloudflare },
    integrations: { ...KEEP, google },
    continueWithout: ["mail", "google"],
  });
  expect(response.status).toBe(422);
  const body = await response.text();
  expect(body).not.toContain(MADE_UP_SECRET);
  expect(JSON.parse(body).reports).toMatchObject([
    { target: "mail", results: [{ kind: "refused", field: "apiToken" }] },
    { target: "google", results: [{ kind: "unreachable" }] },
  ]);
  expect(await readdir(directory)).toEqual([]);
});

test("a storage check finds the region and never follows a redirect", async () => {
  asked = [];
  const [accepted] = await checkBuilds("https://s3.example.com/storage");
  expect(accepted?.results).toMatchObject([
    { kind: "accepted", region: "eu-west-1" },
    { kind: "accepted", region: "eu-west-1" },
    { kind: "not-checked" },
  ]);
  // The registry puts the bucket in the path, uploads put it in the host name.
  expect(new Set(asked)).toEqual(new Set(["/storage/images", "/storage/"]));

  asked = [];
  const [moved] = await checkBuilds("https://s3.example.com/moved");
  expect(moved?.results[0]).toMatchObject({
    kind: "refused",
    field: "endpoint",
  });
  expect(asked).not.toContain("/followed");
});
