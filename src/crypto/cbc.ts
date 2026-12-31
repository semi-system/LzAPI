import { createCipheriv, createDecipheriv } from "node:crypto";
import { malformed } from "../errors.ts";

/** The protocol always starts from an all-zero vector. */
const IV = Buffer.alloc(16);

const algorithm = (key: Uint8Array) => (key.length === 16 ? "aes-128-cbc" : "aes-256-cbc");

export function seal(key: Uint8Array, plain: Uint8Array | string, iv: Uint8Array = IV): Buffer {
  const cipher = createCipheriv(algorithm(key), key, iv);
  return Buffer.concat([cipher.update(typeof plain === "string" ? Buffer.from(plain) : plain), cipher.final()]);
}

export function open(key: Uint8Array, sealed: Uint8Array, iv: Uint8Array = IV): Buffer {
  if (sealed.length === 0 || sealed.length % 16 !== 0) throw malformed();
  try {
    const cipher = createDecipheriv(algorithm(key), key, iv);
    return Buffer.concat([cipher.update(sealed), cipher.final()]);
  } catch (cause) {
    throw malformed(undefined, cause);
  }
}

/** Unlike `Buffer.from`, refuses what is not base64. */
export function fromBase64(text: string): Buffer {
  const trimmed = text.trim();
  if (trimmed.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(trimmed)) throw malformed("not base64");
  return Buffer.from(trimmed, "base64");
}

export function openBase64(key: Uint8Array, text: string): Buffer {
  return open(key, fromBase64(text));
}
