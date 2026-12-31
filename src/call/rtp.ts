/** Packets of sound and pictures, as in RFC 3550, with a number that counts everything we send (RFC 5285). */

export const OPUS = 112;
/** 20 ms of one channel at 16 kHz. */
export const SAMPLES = 320;
/** The numbers of the marks for a room: with one counter, or with one for each of three. */
const SHORT_MARK = 12;
const LONG_MARK = 14;

export interface Packet {
  kind: number;
  marked: boolean;
  sequence: number;
  timestamp: number;
  source: number;
  /** Counts everything that the other side sends, sound and pictures alike. */
  counter: number | undefined;
  /** Only in a room, where the relay may leave some packets out. */
  mark: Mark | undefined;
  payload: Buffer;
}

/** A layer is three times the size of the picture, counted from the smallest, plus how often it comes. */
export interface Mark {
  layer: number;
  /** Up to which layer everything comes. Those above it are of no use. */
  target: number;
  /** Takes the place of the number of the packet, which has gaps where something was left out. */
  sequence: number;
}

/** Up to where the extension follows. */
export function begin(kind: number, isMarked: boolean, sequence: number, timestamp: number, source: number): Buffer {
  const packet = Buffer.alloc(12);
  packet[0] = 0x90;
  packet[1] = kind | (isMarked ? 0x80 : 0);
  packet.writeUInt16BE(sequence, 2);
  packet.writeUInt32BE(timestamp >>> 0, 4);
  packet.writeUInt32BE(source >>> 0, 8);
  return packet;
}

/** Counts what we send, so that the other side can put it in order. */
export class SoundSender {
  readonly source: number;
  #sequence: number;
  timestamp: number;
  #counter = 0;
  packets = 0;
  bytes = 0;

  /** All of them should be random. */
  constructor(source: number, sequence: number, timestamp: number) {
    this.source = source;
    this.#sequence = sequence & 0xffff;
    this.timestamp = timestamp >>> 0;
  }

  /** `isFirst` marks the first sound after a silence. */
  next(opus: Uint8Array, isFirst: boolean): { sequence: number; packet: Buffer } {
    const sequence = this.#sequence;
    const packet = Buffer.concat([begin(OPUS, isFirst, sequence, this.timestamp, this.source), this.count(), opus]);
    this.#sequence = (sequence + 1) & 0xffff;
    this.timestamp = (this.timestamp + SAMPLES) >>> 0;
    this.packets++;
    this.bytes += opus.length;
    return { sequence, packet };
  }

  /** The extension with the next number of everything we send. With `sequence`, also a mark for a room: the only layer there is. */
  count(sequence?: number): Buffer {
    this.#counter = (this.#counter + 1) & 0xffff;
    const [high, low] = [this.#counter >> 8, this.#counter & 0xff];
    if (sequence === undefined) return Buffer.of(0xbe, 0xde, 0, 1, 0x51, high, low, 0);
    return Buffer.of(0xbe, 0xde, 0, 2, 0x51, high, low, (SHORT_MARK << 4) | 2, 0, sequence >> 8, sequence & 0xff, 0);
  }
}

/** `undefined` if this is no such packet, or there is nothing in it. */
export function read(packet: Buffer): Packet | undefined {
  if (packet.length < 12 || packet[0]! >> 6 !== 2) return undefined;
  const first = packet[0]!;
  let at = 12 + 4 * (first & 0x0f);
  let counter: number | undefined;
  let mark: Mark | undefined;
  if (first & 0x10) {
    if (packet.length < at + 4) return undefined;
    const end = at + 4 + 4 * packet.readUInt16BE(at + 2);
    if (packet.length < end) return undefined;
    if (packet.readUInt16BE(at) === 0xbede) ({ counter, mark } = readParts(packet.subarray(at + 4, end)));
    at = end;
  }
  let payload = packet.subarray(at);
  if (first & 0x20) {
    const padding = payload.at(-1) ?? 0;
    if (padding === 0 || padding > payload.length) return undefined;
    payload = payload.subarray(0, payload.length - padding);
  }
  if (payload.length === 0) return undefined;
  return {
    kind: packet[1]! & 0x7f, marked: (packet[1]! & 0x80) !== 0, sequence: packet.readUInt16BE(2), timestamp: packet.readUInt32BE(4),
    source: packet.readUInt32BE(8), counter, mark, payload,
  };
}

/** Each part says in one byte what it is and how long less one. */
function readParts(parts: Buffer): { counter: number | undefined; mark: Mark | undefined } {
  let counter: number | undefined;
  let mark: Mark | undefined;
  for (let at = 0; at < parts.length; ) {
    const head = parts[at]!;
    if (head === 0) {
      at++;
      continue;
    }
    const part = parts.subarray(at + 1, at + 2 + (head & 0x0f));
    if (part.length < (head & 0x0f) + 1) break;
    const number = head >> 4;
    if (number === 5 && part.length >= 2) counter = part.readUInt16BE(0);
    if (number === SHORT_MARK || number === LONG_MARK) {
      const [layer, target] = [part[0]! >> 4, part[0]! & 0x0f];
      const place = 1 + 2 * (number === LONG_MARK ? target % 3 : 0);
      if (part.length >= place + 2) mark = { layer, target, sequence: part.readUInt16BE(place) };
    }
    at += 1 + part.length;
  }
  return { counter, mark };
}

/** The difference between two numbers of 16 bits that go on from 0 after the last. */
export const ahead16 = (number: number, from: number) => (((number - from) & 0xffff) << 16) >> 16;
