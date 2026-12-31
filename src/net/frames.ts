import { fromBase64 } from "../crypto/cbc.ts";
import { openFrame } from "../crypto/frame.ts";
import { type Loose, numberOf, parseJson } from "../json.ts";

const VERSION = 1;
const HEADER = 4;

export interface Frame {
  cmd: number;
  sub: number;
  /** Decrypted. `null` when the frame has no body. */
  body: Loose;
}

export function encodeFrame(cmd: number, sub: number, body: unknown): Buffer {
  return Buffer.concat([Buffer.of(VERSION, cmd & 0xff, cmd >> 8, sub), Buffer.from(JSON.stringify(body ?? null))]);
}

/** Decodes the frames of one connection. The key arrives in its first frame, so every connection needs its own. */
export class FrameCodec {
  #key: Buffer | undefined;

  /** Throws for anything that cannot be understood; the connection stays usable. */
  decode(bytes: Buffer): Frame | undefined {
    if (bytes.length < HEADER) return undefined;
    const frame = (body: Loose): Frame => ({ cmd: bytes.readUInt16LE(1), sub: bytes[3]!, body });
    if (bytes.length === HEADER) return frame(null);
    const envelope = parseJson(bytes.subarray(HEADER));
    if (typeof envelope !== "object" || envelope === null) return undefined;
    if (typeof envelope.key === "string" && envelope.key) this.#key = fromBase64(envelope.key);
    if (typeof envelope.data !== "string") return frame(envelope); // Already plain JSON.
    const plain = openFrame(this.#key, numberOf(envelope.encrypt) ?? 0, envelope.data);
    return frame(plain.length === 0 ? null : parseJson(plain));
  }
}
