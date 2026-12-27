import { isIP } from "node:net";
import type { IntegrationSettings } from "../settings.js";
import { type AwsCredentials, signedGetHeaders } from "./aws-signature.js";
import { type Checker, notChecked, refused } from "./checker.js";
import { type ProviderRequest, unexpectedAnswer } from "./provider-request.js";

type BuildSettings = IntegrationSettings["builds"];
type BucketField = "registryBucket" | "sourceBucket";
type AddressStyle = (endpoint: URL, bucket: string) => string;

const PROVIDER = "the build storage";
const DEFAULT_REGION = "auto";
const WRONG_REGION_ERROR = "AuthorizationHeaderMalformed";
const NOT_STORAGE =
  "This address does not answer like S3-compatible storage. Check it.";

const asPath: AddressStyle = ({ origin, pathname }, bucket) =>
  `${origin}${pathname.replace(/\/+$/, "")}/${encodeURIComponent(bucket)}`;

// The AWS SDK puts the bucket in the host name when that gives a valid one.
const asHost: AddressStyle = (endpoint, bucket) => {
  const isHostLabel = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket);
  const isAddress = isIP(endpoint.hostname.replace(/^\[|\]$/g, "")) !== 0;
  if (!isHostLabel || isAddress) return asPath(endpoint, bucket);
  const { protocol, host, pathname } = endpoint;
  return `${protocol}//${bucket}.${host}${pathname.replace(/\/*$/, "/")}`;
};

// The registry is configured with forcepathstyle; uploads go through the SDK.
const ADDRESS_STYLE: Record<BucketField, AddressStyle> = {
  registryBucket: asPath,
  sourceBucket: asHost,
};

type ListOptions = AwsCredentials & { address: string; region: string };

async function listBucket(options: ListOptions, request: ProviderRequest) {
  const { address, region, accessKeyId, secretAccessKey } = options;
  const url = new URL(`${address}?list-type=2&max-keys=1`);
  const headers = signedGetHeaders({
    url,
    region,
    service: "s3",
    accessKeyId,
    secretAccessKey,
  });
  const answer = await request(PROVIDER, url.href, { headers });
  return {
    answer,
    error: /<Code>(\w+)<\/Code>/.exec(answer.body)?.[1],
    region: /<Region>([a-z0-9-]+)<\/Region>/.exec(answer.body)?.[1],
  };
}

async function checkBucket(
  settings: BuildSettings,
  field: BucketField,
  request: ProviderRequest,
) {
  const { accessKeyId, secretAccessKey, region: chosen } = settings;
  const address = ADDRESS_STYLE[field](
    new URL(settings.endpoint),
    settings[field],
  );
  const keys = { address, accessKeyId, secretAccessKey };
  const first = await listBucket(
    { ...keys, region: chosen ?? DEFAULT_REGION },
    request,
  );
  const expected =
    first.error === WRONG_REGION_ERROR ? first.region : undefined;
  if (chosen && expected) {
    return refused("region", `This storage is in the region ${expected}.`);
  }
  const region = expected ?? chosen ?? DEFAULT_REGION;
  const { answer, error } = expected
    ? await listBucket({ ...keys, region }, request)
    : first;

  switch (error) {
    case "InvalidAccessKeyId":
      return refused("accessKeyId", "The storage does not know this key.");
    case "SignatureDoesNotMatch":
      return refused(
        "secretAccessKey",
        "The storage did not accept this secret for the access key.",
      );
    case "RequestTimeTooSkewed":
      return refused(
        "endpoint",
        "The clock of this machine differs too much from the storage. Correct it.",
      );
    case "NoSuchBucket":
    case "InvalidBucketName":
      return refused(field, "The storage has no bucket with this name.");
    case "AccessDenied":
      return refused(
        field,
        "The storage did not let this key list the bucket. Check the name and what the key may do.",
      );
  }
  if (answer.status >= 300 && answer.status < 400) {
    return refused(
      "endpoint",
      "This address sends requests on to another one. Enter the final address.",
    );
  }
  if (answer.status === 401 || (error && answer.status === 403)) {
    return refused("accessKeyId", "The storage did not accept these keys.");
  }
  if (error) throw unexpectedAnswer(PROVIDER, answer);
  if (answer.status !== 200 || !answer.body.includes("<ListBucketResult")) {
    return refused("endpoint", NOT_STORAGE);
  }
  return { kind: "accepted", region } as const;
}

export const checkBuilds: Checker<BuildSettings> = async (
  settings,
  request,
) => {
  const [registry, source] = await Promise.all([
    checkBucket(settings, "registryBucket", request),
    checkBucket(settings, "sourceBucket", request),
  ]);
  if (registry.kind === "refused" || source.kind === "refused") {
    return [registry, source];
  }
  if (registry.region !== source.region) {
    return [
      refused(
        "sourceBucket",
        `This bucket is in ${source.region}, and the other one in ${registry.region}. Use two buckets in the same region.`,
      ),
    ];
  }
  return [
    registry,
    source,
    notChecked(
      "Whether the storage keys may write. They can list both buckets.",
    ),
  ];
};
