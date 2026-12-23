// AES-256-GCM round-trip for ProviderCredential payloads. Single root key
// from env STACKBERTH_CREDENTIALS_ENC_KEY (32 bytes, base64-encoded). The IV is
// random per encryption; storage format is base64(iv || ciphertext || tag).
//
// Decryption is the *only* path that reads payload_encrypted_b64 out of
// provider_credentials. It runs inside whichever adapter needs the credential
// at provider-call time; the payload never reaches the request handler or
// the UI.
//
// Generate a key for a new environment:
//   openssl rand -base64 32

const KEY_LEN_BYTES = 32; // AES-256
const IV_LEN_BYTES = 12; // GCM standard

let cachedKey: CryptoKey | null = null;

async function getKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const raw = process.env.STACKBERTH_CREDENTIALS_ENC_KEY;
  if (!raw) {
    throw new Error(
      "STACKBERTH_CREDENTIALS_ENC_KEY is required (32 bytes, base64)",
    );
  }
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== KEY_LEN_BYTES) {
    throw new Error(
      `STACKBERTH_CREDENTIALS_ENC_KEY must decode to ${KEY_LEN_BYTES} bytes; got ${bytes.length}`,
    );
  }
  cachedKey = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return cachedKey;
}

export async function encryptPayload(plaintext: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(plaintext),
    ),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  return Buffer.from(out).toString("base64");
}

export async function decryptPayload(b64: string): Promise<string> {
  const key = await getKey();
  const buf = Buffer.from(b64, "base64");
  if (buf.length <= IV_LEN_BYTES) {
    throw new Error("encrypted payload too short");
  }
  const iv = buf.subarray(0, IV_LEN_BYTES);
  const ct = buf.subarray(IV_LEN_BYTES);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}
