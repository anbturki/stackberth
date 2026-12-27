import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { checkSettings } from "./checked-settings.js";
import { checkCredentials, type Send } from "./credentials/index.js";
import { DockerError } from "./docker.js";
import { describeSetup } from "./environment.js";
import { install } from "./install.js";
import type { Installation } from "./installation.js";
import { SetupRefusedError } from "./refusal.js";
import {
  checkSchema,
  type InstallRequest,
  installSchema,
  type SetupEvent,
} from "./settings.js";

const LOOPBACK = "127.0.0.1";
const PAGE_DIRECTORY = fileURLToPath(new URL("../page/", import.meta.url));
const MAX_BODY_BYTES = 128 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const SECURITY_HEADERS = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export type SetupServer = {
  url: string;
  port: number;
  finished: Promise<void>;
  close: () => void;
};

type SetupServerOptions = {
  installation: Installation;
  version: string;
  port: number;
  onEvent: (event: SetupEvent) => void;
  send?: Send;
};

function sameSecret(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readCookie(request: IncomingMessage, name: string) {
  const pairs = (request.headers.cookie ?? "").split("; ");
  const pair = pairs.find((entry) => entry.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new SetupRefusedError("Too much data");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    "content-type": "application/json",
  });
  response.end(JSON.stringify(body));
}

async function sendPageFile(response: ServerResponse, pathname: string) {
  const file = normalize(
    join(PAGE_DIRECTORY, pathname === "/" ? "index.html" : pathname),
  );
  const contentType = CONTENT_TYPES[extname(file)];
  const isInsidePage = file.startsWith(normalize(PAGE_DIRECTORY + sep));
  if (!isInsidePage || !contentType) {
    sendJson(response, 404, { message: "Not found" });
    return;
  }
  try {
    const content = await readFile(file);
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      "content-type": contentType,
    });
    response.end(content);
  } catch {
    sendJson(response, 404, { message: "Not found" });
  }
}

function failureMessage(error: unknown): string {
  if (error instanceof SetupRefusedError || error instanceof DockerError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export async function startSetupServer(
  options: SetupServerOptions,
): Promise<SetupServer> {
  const { installation, version, onEvent, send = fetch } = options;
  const token = randomBytes(32).toString("base64url");
  const stopping = new AbortController();
  const listeners = new Set<ServerResponse>();
  let events: SetupEvent[] = [];
  let installing = false;
  let finish = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });

  const emit = (event: SetupEvent) => {
    if (event.type !== "output") events.push(event);
    onEvent(event);
    for (const listener of listeners) {
      listener.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  const streamEvents = (response: ServerResponse) => {
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      "content-type": "text/event-stream",
    });
    for (const event of events) {
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    listeners.add(response);
    response.on("close", () => listeners.delete(response));
  };

  const stoppingOrClosed = (response: ServerResponse) => {
    const closed = new AbortController();
    response.once("close", () => closed.abort());
    return AbortSignal.any([stopping.signal, closed.signal]);
  };

  const sendCheck = async (
    request: IncomingMessage,
    response: ServerResponse,
  ) => {
    const parsed = checkSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 422, { message: z.prettifyError(parsed.error) });
      return;
    }
    const signal = stoppingOrClosed(response);
    const reports = await checkCredentials(parsed.data, { send, signal });
    sendJson(response, 200, { reports });
  };

  const runInstall = async (
    installRequest: InstallRequest,
    response: ServerResponse,
  ) => {
    const signal = stoppingOrClosed(response);
    const { input, reports, blocking } = await checkSettings(installRequest, {
      send,
      signal,
    });
    // The person left or reloaded the page, so nobody expects an install.
    if (signal.aborted) return;
    if (blocking.length > 0) {
      sendJson(response, 422, {
        message: "Some settings were not accepted. Nothing was saved.",
        reports,
      });
      return;
    }
    events = [];
    sendJson(response, 202, {});
    emit({ type: "checked", reports });
    try {
      await install({
        installation,
        input,
        version,
        emit,
        relaysCodes: true,
        signal: stopping.signal,
      });
    } catch (error) {
      emit({ type: "failed", message: failureMessage(error) });
    }
  };

  const startInstall = async (
    request: IncomingMessage,
    response: ServerResponse,
  ) => {
    const parsed = installSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      sendJson(response, 422, { message: z.prettifyError(parsed.error) });
      return;
    }
    if (installing) {
      sendJson(response, 409, { message: "Setup is already running" });
      return;
    }
    installing = true;
    try {
      await runInstall(parsed.data, response);
    } finally {
      installing = false;
    }
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const { port } = server.address() as { port: number };
    const hosts = [`${LOOPBACK}:${port}`, `localhost:${port}`];
    const host = request.headers.host ?? "";
    if (!hosts.includes(host)) {
      sendJson(response, 403, { message: "Unknown host" });
      return;
    }
    const url = new URL(request.url ?? "/", `http://${host}`);
    const cookieName = `stackberth-setup-${port}`;
    if (sameSecret(url.searchParams.get("token") ?? undefined, token)) {
      response.writeHead(303, {
        ...SECURITY_HEADERS,
        location: "/",
        "set-cookie": `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`,
      });
      response.end();
      return;
    }
    if (!sameSecret(readCookie(request, cookieName), token)) {
      sendJson(response, 401, {
        message: "Open the full link printed in your terminal.",
      });
      return;
    }

    const route = `${request.method} ${url.pathname}`;
    if (request.method === "POST" && request.headers.origin !== url.origin) {
      sendJson(response, 403, { message: "Unknown origin" });
      return;
    }
    switch (route) {
      case "GET /setup/state":
        sendJson(
          response,
          200,
          describeSetup(await installation.readEnv(), version),
        );
        return;
      case "GET /setup/events":
        streamEvents(response);
        return;
      case "POST /setup/check":
        await sendCheck(request, response);
        return;
      case "POST /setup/install":
        await startInstall(request, response);
        return;
      case "POST /setup/finish":
        sendJson(response, 202, {});
        finish();
        return;
    }
    if (request.method !== "GET") {
      sendJson(response, 405, { message: "Not allowed" });
      return;
    }
    await sendPageFile(response, url.pathname);
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      sendJson(response, 400, { message: failureMessage(error) });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, LOOPBACK, resolve);
  });
  const { port } = server.address() as { port: number };

  return {
    url: `http://${LOOPBACK}:${port}/?token=${token}`,
    port,
    finished,
    close() {
      stopping.abort();
      server.close();
      server.closeAllConnections();
    },
  };
}
