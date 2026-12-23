// Envelope encryption for tenant secrets (service_env_var values).
//
// Two-key model:
//   KEK (Key-Encryption-Key) - 32 random bytes, base64, in env SECRETS_KEK_BASE64.
//                              Mounted into the console pod from the environment.
//                              Never touches DB. Rotation = re-wrap every DEK row.
//   DEK (Data-Encryption-Key) - 32 random bytes per organization. Persisted in
//                              organization_secret_dek.dek_wrapped as KEK.wrap(DEK).
//                              Decrypted on demand inside the console process.
//
// Per-value ciphertext layout (AES-256-GCM):
//   nonce(12) || ciphertext || tag(16)
// AAD is bound to the row coordinates so a swapped ciphertext (e.g. row id
// renamed) fails decryption: AAD = `${orgId}|${serviceId}|${environmentId}|${key}`.
//
// The crypto runs in @aliturki/stackberth-db so the API layer never sees plaintext key
// material; only encryptValue/decryptValue cross the boundary.

const KEK_LEN_BYTES = 32;
const DEK_LEN_BYTES = 32;
export const NONCE_LEN_BYTES = 12;
export const GCM_TAG_LEN_BYTES = 16;

// Web Crypto's TS types want Uint8Array backed by ArrayBuffer (not the
// wider ArrayBufferLike that Buffer / TextEncoder return). Copy the view
// into a fresh ArrayBuffer so the type checker is happy and we never
// accidentally hand subtle a shared buffer.
function toArrayBufferView(
  src: ArrayBufferView | Uint8Array,
): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(src.byteLength);
  const view = new Uint8Array(buf);
  view.set(
    src instanceof Uint8Array
      ? src
      : new Uint8Array(src.buffer, src.byteOffset, src.byteLength),
  );
  return view;
}

let cachedKek: CryptoKey | null = null;

async function getKek(): Promise<CryptoKey> {
  if (cachedKek) return cachedKek;
  const raw = process.env.SECRETS_KEK_BASE64;
  if (!raw) {
    throw new Error(
      "SECRETS_KEK_BASE64 is required (32 bytes, base64) for tenant secret encryption",
    );
  }
  const bytes = toArrayBufferView(Buffer.from(raw, "base64"));
  if (bytes.length !== KEK_LEN_BYTES) {
    throw new Error(
      `SECRETS_KEK_BASE64 must decode to ${KEK_LEN_BYTES} bytes; got ${bytes.length}`,
    );
  }
  cachedKek = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return cachedKek;
}

export function generateDekRaw(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(DEK_LEN_BYTES));
}

// Wrap a DEK with the KEK. No AAD: rotation is across the entire DEK set,
// and wrapped DEKs are stored in a single-purpose column.
export async function wrapDek(dekRaw: Uint8Array): Promise<Buffer> {
  if (dekRaw.length !== DEK_LEN_BYTES) {
    throw new Error(`DEK must be ${DEK_LEN_BYTES} bytes; got ${dekRaw.length}`);
  }
  const kek = await getKek();
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      kek,
      toArrayBufferView(dekRaw),
    ),
  );
  return Buffer.concat([nonce, ct]);
}

export async function unwrapDek(wrapped: Buffer): Promise<CryptoKey> {
  const raw = await unwrapDekRaw(wrapped);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

// Raw 32-byte form, for keys that feed a KDF rather than AES-GCM directly
// (the tenant keyring root is HKDF-derived into purpose subkeys).
export async function unwrapDekRaw(
  wrapped: Buffer,
): Promise<Uint8Array<ArrayBuffer>> {
  const kek = await getKek();
  if (wrapped.length <= NONCE_LEN_BYTES) {
    throw new Error("wrapped DEK too short");
  }
  const nonce = toArrayBufferView(wrapped.subarray(0, NONCE_LEN_BYTES));
  const ct = toArrayBufferView(wrapped.subarray(NONCE_LEN_BYTES));
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, kek, ct),
  );
}

export type ValueAad = {
  orgId: string;
  serviceId: string;
  environmentId: string;
  key: string;
};

export type ProjectVarAad = {
  orgId: string;
  projectId: string;
  key: string;
};

export type EnvironmentVarAad = {
  orgId: string;
  environmentId: string;
  key: string;
};

function aadBytes(aad: ValueAad): Uint8Array<ArrayBuffer> {
  return toArrayBufferView(
    new TextEncoder().encode(
      `${aad.orgId}|${aad.serviceId}|${aad.environmentId}|${aad.key}`,
    ),
  );
}

// Distinct scope prefixes prevent a ciphertext copied between scopes from
// decrypting under the wrong AAD. proj: and env: never collide with
// service AAD shape because the latter has 4 pipe-delimited fields.
function projectAadBytes(aad: ProjectVarAad): Uint8Array<ArrayBuffer> {
  return toArrayBufferView(
    new TextEncoder().encode(`${aad.orgId}|proj:${aad.projectId}|${aad.key}`),
  );
}

function environmentAadBytes(aad: EnvironmentVarAad): Uint8Array<ArrayBuffer> {
  return toArrayBufferView(
    new TextEncoder().encode(
      `${aad.orgId}|env:${aad.environmentId}|${aad.key}`,
    ),
  );
}

export async function encryptValue(
  dek: CryptoKey,
  plaintext: string,
  aad: ValueAad,
): Promise<Buffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: aadBytes(aad) },
      dek,
      toArrayBufferView(new TextEncoder().encode(plaintext)),
    ),
  );
  return Buffer.concat([nonce, ct]);
}

export async function decryptValue(
  dek: CryptoKey,
  ciphertext: Buffer,
  aad: ValueAad,
): Promise<string> {
  if (ciphertext.length <= NONCE_LEN_BYTES) {
    throw new Error("ciphertext too short");
  }
  const nonce = toArrayBufferView(ciphertext.subarray(0, NONCE_LEN_BYTES));
  const ct = toArrayBufferView(ciphertext.subarray(NONCE_LEN_BYTES));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: aadBytes(aad) },
    dek,
    ct,
  );
  return new TextDecoder().decode(pt);
}

export async function encryptProjectVar(
  dek: CryptoKey,
  plaintext: string,
  aad: ProjectVarAad,
): Promise<Buffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: projectAadBytes(aad) },
      dek,
      toArrayBufferView(new TextEncoder().encode(plaintext)),
    ),
  );
  return Buffer.concat([nonce, ct]);
}

export async function decryptProjectVar(
  dek: CryptoKey,
  ciphertext: Buffer,
  aad: ProjectVarAad,
): Promise<string> {
  if (ciphertext.length <= NONCE_LEN_BYTES) {
    throw new Error("ciphertext too short");
  }
  const nonce = toArrayBufferView(ciphertext.subarray(0, NONCE_LEN_BYTES));
  const ct = toArrayBufferView(ciphertext.subarray(NONCE_LEN_BYTES));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: projectAadBytes(aad) },
    dek,
    ct,
  );
  return new TextDecoder().decode(pt);
}

export async function encryptEnvironmentVar(
  dek: CryptoKey,
  plaintext: string,
  aad: EnvironmentVarAad,
): Promise<Buffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: environmentAadBytes(aad) },
      dek,
      toArrayBufferView(new TextEncoder().encode(plaintext)),
    ),
  );
  return Buffer.concat([nonce, ct]);
}

export async function decryptEnvironmentVar(
  dek: CryptoKey,
  ciphertext: Buffer,
  aad: EnvironmentVarAad,
): Promise<string> {
  if (ciphertext.length <= NONCE_LEN_BYTES) {
    throw new Error("ciphertext too short");
  }
  const nonce = toArrayBufferView(ciphertext.subarray(0, NONCE_LEN_BYTES));
  const ct = toArrayBufferView(ciphertext.subarray(NONCE_LEN_BYTES));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: environmentAadBytes(aad) },
    dek,
    ct,
  );
  return new TextDecoder().decode(pt);
}
