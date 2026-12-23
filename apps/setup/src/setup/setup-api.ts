import type { SetupEvent, SetupInput, SetupState } from "stackberth/settings";

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body: { message?: string } = await response.json();
    throw new Error(body.message ?? "The setup command did not accept this.");
  }
  return response;
}

export async function fetchState(): Promise<SetupState> {
  const response = await request("/setup/state");
  return response.json();
}

export async function startInstall(input: SetupInput): Promise<void> {
  await request("/setup/install", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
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
