import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openInstallation } from "./src/installation";
import { type SetupServer, startSetupServer } from "./src/setup-server";

let directory: string;
let server: SetupServer;
let origin: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "stackberth-"));
  server = await startSetupServer({
    installation: openInstallation(directory),
    version: "0.0.0",
    port: 0,
    onEvent: () => undefined,
  });
  origin = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  server.close();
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

  const crossSite = await fetch(`${origin}/setup/install`, {
    method: "POST",
    headers: { cookie, origin: "https://attacker.example" },
    body: "{}",
  });
  expect(crossSite.status).toBe(403);
});
