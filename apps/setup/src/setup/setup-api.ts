import type {
  CheckInput,
  CheckReport,
  InstallRequest,
  SetupEvent,
  SetupState,
} from "stackberth/settings";

type Refusal = { message?: string; reports?: CheckReport[] };

export class SettingsRefusedError extends Error {
  readonly reports: CheckReport[];

  constructor(reports: CheckReport[]) {
    super("Some settings were not accepted.");
    this.reports = reports;
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const { message, reports }: Refusal = await response.json();
    if (reports) throw new SettingsRefusedError(reports);
    throw new Error(message ?? "The setup command did not accept this.");
  }
  return response;
}

function post(path: string, body: object, signal: AbortSignal) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export async function fetchState(): Promise<SetupState> {
  const response = await request("/setup/state");
  return response.json();
}

export async function checkCredentials(
  input: CheckInput,
  signal: AbortSignal,
): Promise<CheckReport[]> {
  const response = await post("/setup/check", input, signal);
  const body: { reports: CheckReport[] } = await response.json();
  return body.reports;
}

export async function startInstall(
  input: InstallRequest,
  signal: AbortSignal,
): Promise<void> {
  await post("/setup/install", input, signal);
}

export async function finishSetup(): Promise<void> {
  await request("/setup/finish", { method: "POST" });
}

type EventHandlers = {
  onEvent: (event: SetupEvent) => void;
  onConnection: (connected: boolean) => void;
};

export function subscribe({ onEvent, onConnection }: EventHandlers) {
  const source = new EventSource("/setup/events");
  source.onopen = () => onConnection(true);
  source.onerror = () => onConnection(false);
  source.onmessage = (message) => onEvent(JSON.parse(message.data));
  return () => source.close();
}
