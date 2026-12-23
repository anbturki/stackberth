const CODE_LINE = /\[mail\] OTP for (\S+) \([\w-]+\): (\d+)/;

export type SignInCode = { email: string; code: string };

export function readSignInCode(line: string): SignInCode | null {
  const [, email, code] = CODE_LINE.exec(line) ?? [];
  if (!email || !code) return null;
  return { email, code };
}
