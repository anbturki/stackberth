// Registry JWT signer. Issues short-lived bearer tokens for the
// stackberth-registry (zot) bearer-auth flow. Build Jobs use these to push;
// K3s nodes use them to pull (via ImagePullSecrets that refresh the
// token before expiry).
//
// Token format follows the Docker Registry Token spec
// (https://distribution.github.io/distribution/spec/auth/token/):
// the `access` claim is the canonical authorization carrier;
// zot validates it against the requested scope.
//
// Algorithm: EdDSA (ed25519). Smaller keys, faster verify than RSA,
// well-supported in jose v6. The signing key + issuer/audience are
// resolved per host cluster (resolveRegistry) and passed in, so this
// module holds no global registry config and no key state.

import { randomUUID } from "node:crypto";
import { jwtVerify, type KeyObject, SignJWT } from "jose";

// The per-host-cluster signing/verifying material, resolved by
// resolveRegistry() from the owning tenant's keyring.
export type RegistrySigner = {
  signingKey: KeyObject | CryptoKey;
  issuer: string;
  audience: string;
};

export type RegistryVerifier = {
  verifyingKey: KeyObject | CryptoKey;
  issuer: string;
  audience: string;
};

// Backdate nbf/iat by this many seconds to absorb clock skew between
// the console process issuing the token and the registry validating
// it. K8s nodes can drift ~1-2s; 5s is a defensive cushion that
// still keeps tokens fresh enough for replay-detection.
const CLOCK_SKEW_LEEWAY_SECONDS = 5;

// The "access" claim is an array; each entry grants a set of actions
// on a typed resource. For our registry, type is always "repository"
// and actions are some subset of ["push", "pull"]. Wildcards are
// supported by zot at the repo-name level; we don't issue wildcard
// tokens in v1.
export type RegistryAccessAction = "push" | "pull";

export type RegistryAccessClaim = {
  type: "repository";
  name: string; // e.g. "acme/api"
  actions: RegistryAccessAction[];
};

export type IssueRegistryTokenInput = {
  // Subject of the token. Stable per-build identifier so audit logs
  // tie back to a specific build_job row (or "k8s-puller-<orgSlug>"
  // for long-lived pull tokens).
  subject: string;
  // List of repos this token can access + which actions.
  access: RegistryAccessClaim[];
  // TTL in seconds. Cap defensively at 24h regardless of caller.
  ttlSeconds: number;
};

const MAX_TTL_SECONDS = 24 * 60 * 60;

export async function issueRegistryToken(
  input: IssueRegistryTokenInput,
  signer: RegistrySigner,
): Promise<{ token: string; expiresAt: Date; jti: string }> {
  const ttl = Math.min(Math.max(1, input.ttlSeconds), MAX_TTL_SECONDS);
  const now = Math.floor(Date.now() / 1000);
  const nbf = now - CLOCK_SKEW_LEEWAY_SECONDS;
  const exp = now + ttl;
  // jti per Docker Registry Token spec
  // (https://distribution.github.io/distribution/spec/auth/token/):
  // "Each JWT MUST have a unique JWT ID". Used for replay prevention
  // and audit-log correlation.
  const jti = randomUUID();

  const token = await new SignJWT({ access: input.access })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setIssuer(signer.issuer)
    .setAudience(signer.audience)
    .setSubject(input.subject)
    .setJti(jti)
    .setIssuedAt(nbf)
    .setNotBefore(nbf)
    .setExpirationTime(exp)
    .sign(signer.signingKey);

  return { token, expiresAt: new Date(exp * 1000), jti };
}

export type VerifiedRegistryToken = {
  subject: string;
  access: RegistryAccessClaim[];
  jti: string;
  exp: Date;
};

// Verify a token previously issued by issueRegistryToken. Used by the
// Docker Registry Token realm endpoint to bootstrap from a long-lived
// dockerconfigjson token into a short-lived per-pull token: kubelet
// presents the long-lived token as basic-auth password; we verify it
// here, then issue a fresh narrow-scope token for the requested repo.
export async function verifyRegistryToken(
  token: string,
  verifier: RegistryVerifier,
): Promise<VerifiedRegistryToken> {
  const { payload } = await jwtVerify(token, verifier.verifyingKey, {
    issuer: verifier.issuer,
    audience: verifier.audience,
    algorithms: ["EdDSA"],
  });
  const access = (payload.access as RegistryAccessClaim[] | undefined) ?? [];
  return {
    subject: String(payload.sub ?? ""),
    access,
    jti: String(payload.jti ?? ""),
    exp: new Date((payload.exp ?? 0) * 1000),
  };
}

// Helper: wrap a registry token in a dockerconfigjson value suitable
// for mounting as a Secret of type kubernetes.io/dockerconfigjson or
// as the contents of a build Pod's ~/.docker/config.json.
//
// We emit BOTH `auth` (Basic anonymous:<token>) AND `registrytoken`
// (bearer JWT). The `registrytoken` field is what containerd/BuildKit
// actually use when present: per containerd's authorizer impl
// (https://github.com/containerd/containerd/blob/main/core/remotes/docker/authorizer.go),
// if RegistryToken is set on the AuthConfig, it's sent directly in the
// `Authorization: Bearer` header on every request, skipping the
// 401 -> realm -> bearer-token OAuth2 dance entirely. This means
// callers don't need a working Docker Registry Token endpoint at the
// realm URL; the bearer is already in hand.
//
// We keep `auth` as a fallback for clients that don't honor
// registrytoken (older docker CLIs, custom puller scripts) so the
// realm flow can still work if someone implements it later.
export function dockerConfigJsonForRegistry(
  registryHost: string,
  token: string,
): string {
  const auth = Buffer.from(`anonymous:${token}`).toString("base64");
  return JSON.stringify({
    auths: {
      [registryHost]: { auth, registrytoken: token },
    },
  });
}
