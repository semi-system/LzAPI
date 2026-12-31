/**
 * Pictures and files of encrypted conversations. They lie at the service in AES-256, and their key stands behind
 * their address.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { malformed } from "../errors.ts";
import { fromBase64 } from "./cbc.ts";

const NAME = "e2esession=";
const IN_BLOCKS = "&version=2";
const KEY = 32;
const NONCE = 12;
const TAG = 16;
/** Films come in pieces that are opened each by itself, so that one can begin anywhere. */
const BLOCK = 4096;

/** The address without its key, and everything that stands for the key. `undefined` if there is none. */
export function takeApart(address: string): { address: string; key: string } | undefined {
  const at = address.indexOf(NAME);
  if (at < 1 || !"?&".includes(address[at - 1]!)) return undefined;
  const key = address.slice(at + NAME.length).split("#")[0]!;
  return key ? { address: address.slice(0, at - 1), key } : undefined;
}

export function putTogether(address: string, key: string): string {
  return `${address}?${NAME}${key}`;
}

/** Seals a whole file, with a new key. */
export function sealFile(plain: Uint8Array): { bytes: Buffer; key: string } {
  const secret = randomBytes(KEY + NONCE);
  const cipher = createCipheriv("aes-256-gcm", secret.subarray(0, KEY), secret.subarray(KEY));
  const bytes = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { bytes, key: Buffer.concat([secret, cipher.getAuthTag()]).toString("base64") };
}

/** Opens a whole file. `key` is what {@link takeApart} has found. */
export function openFile(sealed: Uint8Array, key: string): Buffer {
  if (key.endsWith(IN_BLOCKS)) return openInBlocks(sealed, fromBase64(key.slice(0, -IN_BLOCKS.length)));
  const whole = fromBase64(key);
  if (whole.length !== KEY + NONCE + TAG) throw malformed();
  try {
    const cipher = createDecipheriv("aes-256-gcm", whole.subarray(0, KEY), whole.subarray(KEY, KEY + NONCE));
    cipher.setAuthTag(whole.subarray(KEY + NONCE));
    return Buffer.concat([cipher.update(sealed), cipher.final()]);
  } catch (cause) {
    throw malformed(undefined, cause);
  }
}

function openInBlocks(sealed: Uint8Array, whole: Buffer): Buffer {
  if (whole.length !== KEY + 16) throw malformed();
  const plain = Buffer.from(sealed);
  // What does not fill a block at the end is not sealed.
  for (let at = 0; at + BLOCK <= plain.length; at += BLOCK) {
    const cipher = createDecipheriv("aes-256-ctr", whole.subarray(0, KEY), whole.subarray(KEY));
    cipher.update(plain.subarray(at, at + BLOCK)).copy(plain, at);
  }
  return plain;
}
