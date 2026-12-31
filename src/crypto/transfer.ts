/** The ciphers for messages that a phone hands over. See docs/protocol/transfer.md. */

import { createCipheriv, createHash } from "node:crypto";
import { malformed } from "../errors.ts";
import { KIND, type KeyPair, isSignedBy } from "./curve.ts";
import { derive, openChaCha } from "./kdf.ts";
import { fields } from "./records.ts";

const VERSION = 1;
const SALT = 32;
/** Salt, version, one-time key, nonce, and the seed with its tag. */
const SEALED_SEED = SALT + 1 + 32 + 12 + 32 + 16;

/** Opens the pieces of one request, after the piece with the keys has been read. */
export class TransferSession {
  readonly id: Buffer;
  readonly key: Buffer;
  readonly number: bigint;

  constructor(id: Buffer, key: Buffer, number: bigint) {
    this.id = id;
    this.key = key;
    this.number = number;
  }

  /**
   * Reads the piece that the phone sealed for us, and what else is in it, which may be nothing. `ours` is the key of
   * the transfer and `once` the one of the request.
   */
  static open(piece: Uint8Array, ours: KeyPair, once: KeyPair): { session: TransferSession; extra: Buffer } {
    const envelope = readEnvelope(piece);
    const { sender, seed, number } = envelope;
    const id = sessionId(sender, ours.bare, once.bare);
    if (!id.equals(envelope.sessionId)) throw malformed();
    const signed = Buffer.concat([Buffer.of(6, 3), eightBytes(number), seed]);
    if (!isSignedBy(sender, signed, envelope.signature)) throw malformed("not signed by the phone");
    const salt = seed.subarray(0, SALT);
    if (seed[SALT] !== VERSION) throw malformed(`unknown version ${seed[SALT]}`);
    const fleeting = seed.subarray(SALT + 1, SALT + 33);
    const [first, second] = marks(number);
    const secret = createHash("sha256")
      .update(once.agree(sender))
      .update(ours.agree(sender))
      .update(once.agree(fleeting))
      .digest();
    const purpose = Buffer.concat([Buffer.of(VERSION), sender, ours.bare, once.bare, fleeting, first]);
    const opened = openChaCha(derive(Buffer.alloc(32), secret, purpose), seed.subarray(SALT + 33), Buffer.from("\x01ZaloTrustedSync"));
    const key = derive(salt, opened, "ZaloSyncKey");
    const extra = openChaCha(key, envelope.data, Buffer.concat([id, second, Buffer.of(VERSION)]));
    return { session: new TransferSession(id, key, number), extra };
  }

  /** Opens a piece with messages. */
  read(piece: Uint8Array): Buffer {
    if (piece.length < SALT) throw malformed();
    const salt = piece.subarray(0, SALT);
    const beside = Buffer.concat([this.id, eightBytes(this.number), Buffer.of(VERSION), salt]);
    return openChaCha(derive(salt, this.key, "ZaloSyncMsgSecure"), piece.subarray(SALT), beside);
  }
}

/** A file is a list of pieces, each after its length. */
export function pieces(file: Uint8Array): Buffer[] {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const found: Buffer[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (bytes.length - at < 4) throw malformed();
    const end = at + 4 + bytes.readUInt32LE(at);
    if (end > bytes.length) throw malformed();
    found.push(bytes.subarray(at + 4, end));
    at = end;
  }
  return found;
}

function readEnvelope(piece: Uint8Array) {
  const texts: Buffer[] = Array.from({ length: 6 }, () => Buffer.alloc(0));
  let version = 0n;
  let number = 0n;
  for (const [place, value] of fields(piece)) {
    if (typeof value !== "bigint" && place >= 1 && place <= 5) texts[place] = value;
    else if (typeof value === "bigint" && place === 6) version = value;
    else if (typeof value === "bigint" && place === 7) number = value;
  }
  const [, sessionId, seed, signature, marked, data] = texts as [Buffer, Buffer, Buffer, Buffer, Buffer, Buffer];
  const sender = marked.length === 33 && marked[0] === KIND ? marked.subarray(1) : marked;
  if (version !== BigInt(VERSION) || seed.length !== SEALED_SEED || signature.length !== 64 || sender.length !== 32) throw malformed();
  return { sessionId, seed, signature, sender, data, number };
}

export function sessionId(sender: Uint8Array, ours: Uint8Array, once: Uint8Array): Buffer {
  return createHash("sha256").update(sender).update(ours).update(once).digest();
}

export function eightBytes(number: bigint): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt.asUintN(64, number));
  return bytes;
}

/** Two marks that both sides work out of the number of the session. */
export function marks(number: bigint): [Buffer, Buffer] {
  let state = number;
  const key = Buffer.alloc(32);
  for (let at = 0; at < 32; at += 4) {
    state = BigInt.asUintN(64, state * 6_364_136_223_846_793_005n + 11_634_580_027_462_260_723n);
    const mixed = BigInt.asUintN(32, ((state >> 18n) ^ state) >> 27n);
    const turn = state >> 59n;
    key.writeUInt32LE(Number(BigInt.asUintN(32, (mixed >> turn) | (mixed << (32n - turn)))), at);
  }
  // A counter of four bytes and a nonce of twelve, all of them zeros.
  const stream = createCipheriv("chacha20", key, Buffer.alloc(16)).update(Buffer.alloc(16));
  return [stream.subarray(0, 8), stream.subarray(8)];
}
