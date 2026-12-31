import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { malformed } from "../errors.ts";

/** HMAC with SHA-256, which is the first half of HKDF. */
export const mac = (key: Uint8Array, message: Uint8Array) => createHmac("sha256", key).update(message).digest();

export function derive(salt: Uint8Array, secret: Uint8Array, purpose: Uint8Array | string, length = 32): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, salt, purpose, length));
}

const CHACHA = "chacha20-poly1305";
const NONCE = 12;
const TAG = 16;

/** The nonce, what was sealed, and the tag. */
export function sealChaCha(key: Uint8Array, plain: Uint8Array, beside: Uint8Array): Buffer {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv(CHACHA, key, nonce, { authTagLength: TAG });
  cipher.setAAD(beside, { plaintextLength: plain.length });
  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

export function openChaCha(key: Uint8Array, sealed: Uint8Array, beside: Uint8Array): Buffer {
  if (sealed.length < NONCE + TAG) throw malformed();
  const end = sealed.length - TAG;
  try {
    const cipher = createDecipheriv(CHACHA, key, sealed.subarray(0, NONCE), { authTagLength: TAG });
    cipher.setAAD(beside, { plaintextLength: end - NONCE });
    cipher.setAuthTag(sealed.subarray(end));
    return Buffer.concat([cipher.update(sealed.subarray(NONCE, end)), cipher.final()]);
  } catch (cause) {
    throw malformed(undefined, cause);
  }
}
