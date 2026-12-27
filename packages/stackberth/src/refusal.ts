export const EXIT_CODE = {
  done: 0,
  failed: 1,
  invalidSettings: 2,
  credentialRefused: 3,
  providerUnreachable: 4,
} as const;
export type ExitCode = (typeof EXIT_CODE)[keyof typeof EXIT_CODE];

export class SetupRefusedError extends Error {
  readonly exitCode: ExitCode;

  constructor(message: string, exitCode: ExitCode = EXIT_CODE.failed) {
    super(message);
    this.exitCode = exitCode;
  }
}
