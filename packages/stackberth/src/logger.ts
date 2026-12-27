import { log, note } from "@clack/prompts";

export type Logger = {
  step: (message: string) => void;
  info: (message: string) => void;
  success: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
  highlight: (message: string, title: string) => void;
};

const silent = () => undefined;

export function createLogger({ quiet }: { quiet: boolean }): Logger {
  const output = process.stderr;
  const errors = {
    warn: (message: string) => log.warn(message, { output }),
    error: (message: string) => log.error(message, { output }),
    highlight: note,
  };
  if (quiet) return { ...errors, step: silent, info: silent, success: silent };
  return { ...errors, step: log.step, info: log.info, success: log.success };
}
