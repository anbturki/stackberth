import { createHash, createHmac } from "node:crypto";

const ALGORITHM = "AWS4-HMAC-SHA256";
const SIGNED_HEADERS = "host;x-amz-content-sha256;x-amz-date";

export type AwsCredentials = { accessKeyId: string; secretAccessKey: string };

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();

type SignOptions = AwsCredentials & {
  url: URL;
  region: string;
  service: string;
};

// The query of `url` must already be encoded and sorted by name.
export function signedGetHeaders(options: SignOptions): Record<string, string> {
  const { url, region, service, accessKeyId, secretAccessKey } = options;
  const time = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = time.slice(0, 8);
  const scope = `${date}/${region}/${service}/aws4_request`;
  const payloadHash = sha256("");
  const canonicalRequest = [
    "GET",
    url.pathname,
    url.search.slice(1),
    `host:${url.host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${time}`,
    "",
    SIGNED_HEADERS,
    payloadHash,
  ].join("\n");
  const signingKey = [date, region, service, "aws4_request"].reduce<
    string | Buffer
  >(hmac, `AWS4${secretAccessKey}`);
  const signature = hmac(
    signingKey,
    [ALGORITHM, time, scope, sha256(canonicalRequest)].join("\n"),
  ).toString("hex");
  return {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": time,
    authorization: `${ALGORITHM} Credential=${accessKeyId}/${scope}, SignedHeaders=${SIGNED_HEADERS}, Signature=${signature}`,
  };
}
