// Small HMAC-SHA256 helper for signed state blobs that cross GitHub's
// install -> callback redirect. The GitHub callback is public (no auth
// header survives the cross-site bounce), so we need a self-contained
// signed proof of who initiated the install.
//
// Wire format: <base64url(json)>.<hex hmac>. Not a full JWT; we don't
// need JWS headers or alg negotiation - one signer, one alg.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "@aliturki/stackberth-common/config";

const ALG = "sha256";

function base64UrlEncode(b: Buffer): string {
  return b
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(s: string): Buffer {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function hmac(payload: string): string {
  return createHmac(ALG, config.BETTER_AUTH_SECRET)
    .update(payload)
    .digest("hex");
}

export function signState<T extends Record<string, unknown>>(
  payload: T,
): string {
  const json = JSON.stringify(payload);
  const body = base64UrlEncode(Buffer.from(json, "utf8"));
  const sig = hmac(body);
  return `${body}.${sig}`;
}

export function verifyState<T>(token: string): T | null {
  const dot = token.indexOf(".");
  if (dot === -1) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = hmac(body);
  const sigBuf = Buffer.from(sig, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    return JSON.parse(base64UrlDecode(body).toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function newNonce(): string {
  return randomBytes(16).toString("hex");
}
