/** The backup that a computer makes for the phone. */

import { randomBytes } from "node:crypto";
import { derive, mac, openChaCha, sealChaCha } from "./kdf.ts";

/** Both are the same in every official client. */
const INTERNAL_SECRET = Buffer.from("ZPROTO_BACKUP_INTERNAL_SECRET_v1_9a8b7c6d");
const CLIENT_SECRET = Buffer.from("zT9kL4pW2vN7mX5qR8jC1fH3bB6gY0dM9wK8cQ2sZ5tF7nV4xP1hJ3rL6yG0bD5j");
const PIECE_NAME = Buffer.from("zproto_backup_encryption_v1");

/** Of one backup. Half of what it comes from is known to the server, and half was chosen here. */
export class BackupKey {
  readonly #key: Buffer;

  constructor(serverNonce: Uint8Array, salt: Uint8Array) {
    // The first step of HKDF is taken twice, once with each secret.
    const known = Buffer.concat([serverNonce, CLIENT_SECRET]);
    this.#key = derive(mac(INTERNAL_SECRET, salt), known, "zproto_backup_key_server_base_v1");
  }

  static randomSalt(): Buffer {
    return randomBytes(32);
  }

  /** One block of the file, without its length. */
  seal(plain: Uint8Array): Buffer {
    return sealChaCha(this.#key, plain, PIECE_NAME);
  }

  open(sealed: Uint8Array): Buffer {
    return openChaCha(this.#key, sealed, PIECE_NAME);
  }
}
