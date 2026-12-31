import { createHash, randomBytes } from "node:crypto";
import * as cbc from "./cbc.ts";
import { fromBase64 } from "./cbc.ts";
import { malformed } from "../errors.ts";

const STATIC_KEY = Buffer.from("3FC4F0D2AB50057BCE0D90D9187A22B1", "latin1");

const every2nd = (text: string, from: 0 | 1) => [...text].filter((_, place) => place % 2 === from);
const hexUpper = (bytes: Buffer) => bytes.toString("hex").toUpperCase();

/** Protects one request made before a session exists, and its answer. */
export class RequestCipher {
  /** Which computer asks, sealed with the static key. Sent as `zcid`. */
  readonly requester: string;
  /** Different for every request. Sent as `zcid_ext`. */
  readonly nonce: string;
  readonly #key: Buffer;

  constructor(requester: string, nonce: string) {
    const hash = hexUpper(createHash("md5").update(nonce).digest());
    const letters = [
      ...every2nd(hash, 0).slice(0, 8),
      ...every2nd(requester, 0).slice(0, 12),
      ...every2nd(requester, 1).reverse().slice(0, 12),
    ];
    this.requester = requester;
    this.nonce = nonce;
    this.#key = Buffer.from(letters.join(""), "latin1");
  }

  static create(apiType: number, deviceId: string, firstLaunchMs: number, nonce = RequestCipher.randomNonce()): RequestCipher {
    const requester = hexUpper(cbc.seal(STATIC_KEY, `${apiType},${deviceId},${firstLaunchMs}`));
    return new RequestCipher(requester, nonce);
  }

  static randomNonce(): string {
    return randomBytes(6).toString("hex");
  }

  seal(json: string): string {
    return cbc.seal(this.#key, json).toString("base64");
  }

  open(data: string): Buffer {
    return cbc.openBase64(this.#key, data);
  }
}

/** `tag` is the endpoint's name in lower case without dashes. */
export function sign(tag: string, params: Record<string, string>): string {
  const hash = createHash("md5").update(`zsecure${tag}`);
  for (const name of Object.keys(params).sort()) hash.update(params[name]!);
  return hash.digest("hex");
}

/** The key that the service hands out when signing in. */
export class SessionKey {
  readonly #key: Buffer;

  constructor(base64: string) {
    const key = fromBase64(base64);
    if (key.length !== 16 && key.length !== 32) throw malformed("a session key of an unknown length");
    this.#key = key;
  }

  toBase64(): string {
    return this.#key.toString("base64");
  }

  seal(plain: Uint8Array | string): string {
    return cbc.seal(this.#key, plain).toString("base64");
  }

  open(data: string): Buffer {
    return cbc.openBase64(this.#key, data);
  }
}

/**
 * Encodes a password the way the service expects it. The key follows from the other fields; what protects the
 * password on its way is HTTPS.
 */
export function sealPassword(phone: string, deviceId: string, salt: string, password: string): string {
  const hash = hexUpper(createHash("sha256").update(`9fc5vEW3-${phone}-${deviceId}-${salt}`).digest());
  const key = [...every2nd(hash, 0).slice(0, 16), ...every2nd(hash, 1).reverse().slice(0, 16)].join("");
  return cbc.seal(Buffer.from(key, "latin1"), salt + [...password].reverse().join("")).toString("base64");
}

/** Eight characters, to be used for one attempt only. */
export function randomSalt(): string {
  return randomBytes(4).toString("hex");
}
