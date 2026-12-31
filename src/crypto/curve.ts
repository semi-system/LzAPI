import { createHash, randomBytes } from "node:crypto";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { malformed } from "../errors.ts";

/** Stands before every public key. */
export const KIND = 5;

const { Point } = ed25519;
const { Fp, Fn } = Point;

/** Both halves of a key for agreements. */
export class KeyPair {
  readonly secret: Buffer;
  /** Without the mark of its kind. */
  readonly bare: Buffer;

  constructor(secret: Uint8Array) {
    if (secret.length !== 32) throw malformed("a key of the wrong length");
    this.secret = Buffer.from(secret);
    this.bare = Buffer.from(x25519.getPublicKey(this.secret));
  }

  static random(): KeyPair {
    return new KeyPair(randomBytes(32));
  }

  /** With the mark of its kind before it, as others want it. */
  get public(): Buffer {
    return marked(this.bare);
  }

  /** Fails for keys that would lead to the same secret for everyone. `other` has no mark. */
  agree(other: Uint8Array): Buffer {
    try {
      return Buffer.from(x25519.getSharedSecret(this.secret, other));
    } catch (cause) {
      throw malformed("a key that nobody should use", cause);
    }
  }
}

export function marked(key: Uint8Array): Buffer {
  return Buffer.concat([Buffer.of(KIND), key]);
}

/** Takes the mark of its kind away. */
export function readPublic(key: Uint8Array): Buffer {
  if (key.length !== 33 || key[0] !== KIND) throw malformed("not a public key");
  return Buffer.from(key.subarray(1));
}

/**
 * A signature with a key that is otherwise for agreements: XEdDSA, as Signal describes it. The sign of the point is
 * in the last bit.
 */
export function signWith(key: KeyPair, message: Uint8Array): Buffer {
  const clamped = Buffer.from(key.secret);
  clamped[0]! &= 248;
  clamped[31] = (clamped[31]! & 63) | 64;
  const secret = Fn.create(littleEndian(clamped));
  const point = Point.BASE.multiply(secret).toBytes();
  const random = Fn.create(littleEndian(randomBytes(64)));
  const commitment = Point.BASE.multiply(random).toBytes();
  const answer = Fn.add(random, Fn.mul(challenge(commitment, point, message), secret));
  const signature = Buffer.concat([commitment, toLittleEndian(answer)]);
  signature[63]! |= point[31]! & 0x80;
  return signature;
}

/** Whether `signature` was made by {@link signWith} for the public key `signer`, which has no mark. */
export function isSignedBy(signer: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (signature.length !== 64 || signer.length !== 32) return false;
  try {
    const commitment = signature.subarray(0, 32);
    const answerBytes = Buffer.from(signature.subarray(32));
    const sign = answerBytes[31]! & 0x80;
    answerBytes[31]! &= 0x7f;
    const answer = littleEndian(answerBytes);
    if (answer >= Fn.ORDER) return false;
    // From the curve of Montgomery to that of Edwards: y = (u - 1) / (u + 1)
    const u = Fp.create(littleEndian(signer) & ((1n << 255n) - 1n));
    const bytes = toLittleEndian(Fp.div(Fp.sub(u, 1n), Fp.add(u, 1n)));
    bytes[31]! |= sign;
    const point = Point.fromBytes(bytes);
    const committed = Point.fromBytes(commitment);
    if (point.isSmallOrder() || committed.isSmallOrder()) return false;
    const right = committed.add(point.multiplyUnsafe(challenge(commitment, point.toBytes(), message)));
    return Point.BASE.multiplyUnsafe(answer).equals(right);
  } catch {
    return false;
  }
}

function challenge(commitment: Uint8Array, point: Uint8Array, message: Uint8Array): bigint {
  return Fn.create(littleEndian(createHash("sha512").update(commitment).update(point).update(message).digest()));
}

function littleEndian(bytes: Uint8Array): bigint {
  return BigInt(`0x${Buffer.from(bytes).reverse().toString("hex")}`);
}

function toLittleEndian(number: bigint): Buffer {
  return Buffer.from(number.toString(16).padStart(64, "0"), "hex").reverse();
}
