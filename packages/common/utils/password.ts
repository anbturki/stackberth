// Web Crypto-based password generator. Works in both Bun (server) and
// browser (client "Generate" button). Alphanumeric only so the result
// never needs URL-encoding when interpolated into DATABASE_URL.

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export const DEFAULT_PASSWORD_LENGTH = 32;

export function generateStrongPassword(
  length: number = DEFAULT_PASSWORD_LENGTH,
): string {
  if (length < 8) throw new Error("password length must be >= 8");
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < length; i++) {
    // biome-ignore lint/style/noNonNullAssertion: length-bounded loop
    out += ALPHABET[buf[i]! % ALPHABET.length];
  }
  return out;
}
