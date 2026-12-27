import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "dist/cli.mjs");
const MADE_UP_SECRET = "made-up-secret";

let home: string;
let mailServer: Server;
let mailPort: number;

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "stackberth-"));
  await writeFile(
    join(home, "docker"),
    '#!/bin/sh\necho "$@" >> "$HOME/log"\n',
  );
  await chmod(join(home, "docker"), 0o755);
  mailServer = createServer((socket) => {
    socket.on("error", () => undefined);
    socket.on("data", (command) => {
      const wantsTls = command.toString().startsWith("STARTTLS");
      socket.write(wantsTls ? "502 no\r\n" : "250 ok\r\n");
    });
    socket.write("220 ready\r\n");
  });
  await new Promise<void>((resolve) => {
    mailServer.listen(0, "127.0.0.1", resolve);
  });
  mailPort = (mailServer.address() as { port: number }).port;
});

afterAll(async () => {
  mailServer.close();
  await rm(home, { recursive: true, force: true });
});

async function stackberth(
  args: string[],
  settings?: object,
  env: Record<string, string> = {},
) {
  const child = Bun.spawn(["node", CLI, ...args], {
    env: { PATH: `${home}:${process.env.PATH}`, HOME: home, ...env },
    stdin: new Blob([JSON.stringify(settings ?? {})]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: out + err };
}

const settingsWith = (mail: object) => ({
  app: { port: 47613 },
  admin: { name: "Ada", email: "ada@example.com" },
  mail: {
    provider: "smtp",
    from: "no-reply@example.com",
    host: "0.0.0.0",
    port: mailPort,
    ...mail,
  },
});

test("refused settings stop a script and stay private", async () => {
  const login = { username: "ada", password: MADE_UP_SECRET };
  const refused = await stackberth(["--settings", "-"], settingsWith(login));
  expect(refused.exitCode).toBe(3);
  expect(refused.output).toContain("mail.security");
  expect(refused.output).not.toContain(MADE_UP_SECRET);

  const flag = await stackberth(["--mail-password", MADE_UP_SECRET]);
  expect(flag.exitCode).toBe(2);
  expect(flag.output).toContain("STACKBERTH_SETUP_MAIL_PASSWORD");
  expect(flag.output).not.toContain(MADE_UP_SECRET);
  expect(await readdir(home)).not.toContain(".stackberth");
});

test("a scripted install saves its settings for this user only", async () => {
  const directory = join(home, ".stackberth");
  const installed = await stackberth(
    ["--settings", "-", "--app-name", "Ada Cloud"],
    settingsWith({ security: "none" }),
  );
  expect(installed.exitCode).toBe(0);
  const env = await readFile(join(directory, ".env"), "utf8");
  expect(env).toContain("STACKBERTH_PLATFORM_NAME='Ada Cloud'");
  expect(env).toContain("STACKBERTH_PUBLIC_ORIGIN='http://localhost:47613'");
  expect((await stat(join(directory, ".env"))).mode & 0o777).toBe(0o600);
});

test("uninstall keeps the data and other files", async () => {
  const directory = join(home, ".stackberth");
  await writeFile(join(directory, "notes.txt"), "mine");

  const file = join(directory, ".env");
  const saved = await readFile(file, "utf8");
  await writeFile(file, saved.replace(/^COMPOSE_PROJECT_NAME=.*\n/m, ""));
  const inherited = await stackberth(
    ["uninstall", "--yes", "--delete-data"],
    {},
    { COMPOSE_PROJECT_NAME: "someone-else" },
  );
  expect(inherited.exitCode).not.toBe(0);
  expect(await readFile(join(home, "log"), "utf8")).not.toContain(
    "someone-else",
  );

  expect((await stackberth(["uninstall"])).exitCode).toBe(2);
  expect((await stackberth(["uninstall", "--yes"])).exitCode).toBe(0);
  expect((await readdir(directory)).toSorted()).toEqual([
    ".env",
    ".gitignore",
    "notes.txt",
  ]);
  await stackberth(["uninstall", "--yes", "--delete-data"]);
  expect(await readdir(directory)).toEqual(["notes.txt"]);
});
