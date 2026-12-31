/**
 * What a phone with Android hands over: one encrypted file with a database for each conversation. See "Phones with
 * Android" in docs/protocol/transfer.md.
 */

import {
  type KeyObject,
  constants,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPair,
  privateDecrypt,
} from "node:crypto";
import { promisify } from "node:util";
import xz from "xz-decompress";
import { ZaloError, malformed } from "../errors.ts";
import { fromBase64 } from "./cbc.ts";

/** Every piece of the file is encrypted anew. */
const PIECE = 65_536;
const BLOCK = 16;
const MAGIC = Buffer.from("ZDB4.0\0", "latin1");
/** After the magic and seven bytes of which nobody knows what they mean. */
const HEAD = 14;
const MOST_FILES = 100_000;
const LONGEST_NAME = 1024;

/** The phone encrypts for this one. It should stay the same, or the phone takes us for another computer. */
export class ArchiveKey {
  readonly #key: KeyObject;

  private constructor(key: KeyObject) {
    this.#key = key;
  }

  static async random(): Promise<ArchiveKey> {
    const { privateKey } = await promisify(generateKeyPair)("rsa", { modulusLength: 2048 });
    return new ArchiveKey(privateKey);
  }

  static fromText(text: string): ArchiveKey {
    try {
      return new ArchiveKey(createPrivateKey({ key: fromBase64(text), format: "der", type: "pkcs8" }));
    } catch (cause) {
      throw malformed("a damaged key", cause);
    }
  }

  /** To be kept somewhere safe. */
  toText(): string {
    return this.#key.export({ format: "der", type: "pkcs8" }).toString("base64");
  }

  /** As the phone wants it. */
  get public(): string {
    return createPublicKey(this.#key).export({ format: "der", type: "spki" }).toString("base64");
  }

  /** `key` and `checksum` came with the address of the file. The checksum may be empty. */
  open(key: string, checksum: string, file: Uint8Array): Archive {
    if (checksum && !matches(file, checksum)) throw malformed("the file is damaged");
    const secret = this.#unwrap(fromBase64(key));
    if (secret.length < BLOCK) throw malformed();
    // The letters of the number are the key, not the number itself.
    const letters = Buffer.from(secret.subarray(0, BLOCK).toString("hex").toUpperCase(), "latin1");
    const plain = Buffer.from(file);
    for (let at = 0; at < plain.length; at += PIECE) {
      const piece = plain.subarray(at, at + PIECE);
      // What does not fill a block at the end is as it was.
      const whole = piece.subarray(0, piece.length - (piece.length % BLOCK));
      const cipher = createDecipheriv("aes-256-cbc", letters, Buffer.alloc(BLOCK)).setAutoPadding(false);
      cipher.update(whole).copy(whole);
    }
    return new Archive(plain);
  }

  /** PKCS #1 v1.5. The padding is taken off here, because some versions of Node refuse to do it. */
  #unwrap(sealed: Buffer): Buffer {
    let padded: Buffer;
    try {
      padded = privateDecrypt({ key: this.#key, padding: constants.RSA_NO_PADDING }, sealed);
    } catch (cause) {
      throw malformed(undefined, cause);
    }
    const end = padded.indexOf(0, 2);
    if (padded[0] !== 0 || padded[1] !== 2 || end < 10) throw malformed();
    return padded.subarray(end + 1);
  }
}

/** Some phones say MD5, others SHA-256. */
function matches(file: Uint8Array, checksum: string): boolean {
  const wanted = checksum.trim().toLowerCase();
  const algorithm = { 32: "md5", 64: "sha256" }[wanted.length];
  return algorithm !== undefined && createHash(algorithm).update(file).digest("hex") === wanted;
}

/** An opened file. What is in it is still packed. */
export class Archive {
  readonly #packed: Buffer;
  readonly files: readonly { name: string; size: number }[];

  constructor(plain: Buffer) {
    if (!plain.subarray(0, MAGIC.length).equals(MAGIC)) throw malformed();
    let at = HEAD;
    const take = (length: number) => {
      if (at + length > plain.length) throw malformed();
      return plain.subarray(at, (at += length));
    };
    const number = (most = Infinity) => {
      const value = take(4).readUInt32BE();
      if (value > most) throw malformed();
      return value;
    };
    const files: { name: string; size: number }[] = [];
    const known = new Set<string>();
    for (let left = number(MOST_FILES); left > 0; left--) {
      const name = take(number(LONGEST_NAME)).toString("utf8");
      if (name && known.has(name)) throw malformed();
      known.add(name);
      files.push({ name, size: number() });
    }
    this.files = files;
    this.#packed = plain.subarray(at);
  }

  /**
   * Unpacks one file after the other, so that never more than one is in memory. A name is only a name and never to be
   * used as a path. None may be larger than `largest`.
   */
  async *unpack(largest = 512 * 1024 * 1024): AsyncGenerator<{ name: string; bytes: Buffer }> {
    const packed = this.#packed;
    let given = 0;
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (given >= packed.length) return controller.close();
        controller.enqueue(packed.subarray(given, (given += PIECE)));
      },
    });
    const reader = new xz.XzReadableStream(source).getReader();
    let rest = Buffer.alloc(0);
    try {
      for (const { name, size } of this.files) {
        if (size > largest) throw new ZaloError("too-large", "a file of the phone is larger than allowed");
        const parts = [rest];
        let length = rest.length;
        while (length < size) {
          const { value, done } = await reader.read().catch((cause) => {
            throw malformed("a damaged archive", cause);
          });
          if (done) throw malformed("the archive ends too early");
          parts.push(Buffer.from(value));
          length += value.length;
        }
        const whole = Buffer.concat(parts);
        rest = Buffer.from(whole.subarray(size));
        yield { name, bytes: whole.subarray(0, size) };
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
}
