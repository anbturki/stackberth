// Classifies an infrastructure / orchestration error into a tenant-safe product
// phrase. Raw error text (k8s apiserver errors, pod failure reasons, manifest
// apply failures) embeds namespace / pod / node / quota / admission-webhook
// detail and must never reach a tenant surface (deploy.statusMessage,
// build.statusMessage -> runtime pill + the agent's deploy/build view). The raw
// text stays in server logs for operators.
//
// This is NOT for build CONTENT errors (the BuildKit "failed to solve" /
// Dockerfile reason). Those are product-valuable build feedback that Railway and
// Vercel show, and reach the tenant via the build logs, not through here.

export const FAILURE_CLASSES = [
  "resource-limit",
  "policy-blocked",
  "image-pull",
  "registry-unreachable",
  "timeout",
  "unknown",
] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

const FAILURE_MESSAGE: Record<FailureClass, string> = {
  "resource-limit": "Reached the plan's resource limit.",
  "policy-blocked": "Blocked by a platform policy.",
  "image-pull": "The container image could not be pulled.",
  "registry-unreachable": "The image registry could not be reached.",
  timeout: "Timed out. Please try again.",
  unknown:
    "Something went wrong. Please try again; contact support if it persists.",
};

// First match wins; tested against the lower-cased raw text. Anything unmatched
// falls through to "unknown" so a novel error can never leak verbatim.
const CLASSIFIERS: ReadonlyArray<readonly [RegExp, FailureClass]> = [
  // "exceeded" alone would swallow "deadline exceeded" (a timeout); real quota
  // / LimitRange rejections always carry quota|forbidden|insufficient.
  [/quota|forbidden|limitrange|insufficient/, "resource-limit"],
  [/admission webhook|denied the request|violat|policy/, "policy-blocked"],
  [
    /imagepull|errimagepull|manifest unknown|pull access denied|no such image|image .*not found/,
    "image-pull",
  ],
  [
    /x509|tls handshake|dial tcp|no route to host|registry/,
    "registry-unreachable",
  ],
  [/timeout|timed out|deadline exceeded/, "timeout"],
];

export function classifyFailure(raw: string): FailureClass {
  const text = raw.toLowerCase();
  for (const [re, cls] of CLASSIFIERS) if (re.test(text)) return cls;
  return "unknown";
}

export function toTenantFailureMessage(raw: string): string {
  return FAILURE_MESSAGE[classifyFailure(raw)];
}
