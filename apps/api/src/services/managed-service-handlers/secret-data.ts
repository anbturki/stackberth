export function decodeBase64(b64: string | undefined): string {
  if (!b64) return "";
  return Buffer.from(b64, "base64").toString("utf-8");
}
