import type { KeyObject } from "node:crypto";
import { createPrivateKey, createPublicKey, hkdfSync } from "node:crypto";

// Per-tenant key derivation. The tenant root key (wrapped under the platform
// KEK, see envelope.ts) is HKDF-expanded into purpose-separated subkeys. Never
// reuse one subkey across purposes: distinct `info` labels keep them
// independent, and the version suffix lets a single purpose rotate without
// touching the root.

const ED25519_SEED_LEN = 32;

// PKCS8 DER prefix for an Ed25519 private key (RFC 8410 sec 7): the fixed
// 16-byte SEQUENCE/version/AlgorithmIdentifier/OCTET-STRING header, then the
// 32-byte seed. Node has no seed->keypair primitive, so we frame the seed as
// PKCS8 and let createPrivateKey parse it. Validated: same seed -> same key,
// EdDSA sign/verify round-trips.
const PKCS8_ED25519_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex",
);

export type RegistrySigningKeypair = {
  privateKey: KeyObject;
  publicKeyPem: string;
};

function deriveSubkey(
  rootRaw: Uint8Array,
  tenantId: string,
  label: string,
  version: number,
  length: number,
): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      rootRaw,
      Buffer.from(tenantId),
      `${label}:v${version}`,
      length,
    ),
  );
}

function ed25519FromSeed(seed: Buffer): RegistrySigningKeypair {
  if (seed.length !== ED25519_SEED_LEN) {
    throw new Error(`ed25519 seed must be ${ED25519_SEED_LEN} bytes`);
  }
  const der = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  const privateKey = createPrivateKey({
    key: der,
    format: "der",
    type: "pkcs8",
  });
  const publicKeyPem = createPublicKey(privateKey)
    .export({ type: "spki", format: "pem" })
    .toString();
  return { privateKey, publicKeyPem };
}

export function deriveRegistrySigningKeypair(
  rootRaw: Uint8Array,
  tenantId: string,
  version: number,
): RegistrySigningKeypair {
  const seed = deriveSubkey(
    rootRaw,
    tenantId,
    "registry-signing",
    version,
    ED25519_SEED_LEN,
  );
  return ed25519FromSeed(seed);
}
