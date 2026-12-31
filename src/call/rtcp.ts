/** Reports about sound and pictures, as in RFC 3550. Without them the other side shows a bad connection. */

import { ahead16 } from "./rtp.ts";

const SENDER = 200;
const RECEIVER = 201;
const DESCRIPTION = 202;
const FEEDBACK = 205;
const PICTURE_FEEDBACK = 206;

/** A moment as reports write it: seconds since 1900, and the part of a second in 2⁻³² s. */
function moment(ms: number): { seconds: number; fraction: number; middle: number } {
  const seconds = (Math.floor(ms / 1000) + 2_208_988_800) % 2 ** 32;
  const fraction = Math.floor(((ms % 1000) * 2 ** 32) / 1000);
  // In 2⁻¹⁶ s, which is enough to tell how long something took.
  return { seconds, fraction, middle: (((seconds & 0xffff) << 16) | (fraction >>> 16)) >>> 0 };
}

/** What has reached us from the other side. */
export class Received {
  /** How fast their time counts. */
  readonly #perMs: number;
  source: number | undefined;
  #first = 0;
  /** With how often the numbers have started again. */
  #highest = 0;
  #packets = 0;
  /** Expected and received at the last report. */
  #before = [0, 0];
  /** How unevenly packets arrive, in samples, times 16. */
  #jitter = 0;
  #transit: number | undefined;
  /** The last report of the other side: its own time, and when it came. */
  #heard: [sentAt: number, came: number] = [0, 0];

  /** `clock` is by how much their time goes up in a second. */
  constructor(clock = 16_000) {
    this.#perMs = clock / 1000;
  }

  note(source: number, sequence: number, timestamp: number, nowMs: number): void {
    if (source !== this.source) {
      this.source = source;
      this.#first = this.#highest = sequence;
      this.#packets = this.#jitter = 0;
      this.#before = [0, 0];
      this.#transit = undefined;
    }
    this.#highest += Math.max(0, ahead16(sequence, this.#highest));
    this.#packets++;
    const transit = (Math.floor(nowMs * this.#perMs) - timestamp) | 0;
    if (this.#transit !== undefined) {
      const difference = Math.min(Math.abs((transit - this.#transit) | 0), 1 << 20);
      this.#jitter += difference - ((this.#jitter + 8) >> 4);
    }
    this.#transit = transit;
  }

  /** The other side has told how it sends. */
  heard(sentAt: number, nowMs = Date.now()): void {
    this.#heard = [sentAt, moment(nowMs).middle];
  }

  block(nowMs: number): Buffer | undefined {
    if (this.source === undefined) return undefined;
    const expected = this.#highest - this.#first + 1;
    const [expectedBefore, packetsBefore] = this.#before as [number, number];
    this.#before = [expected, this.#packets];
    const since = expected - expectedBefore;
    const lostSince = Math.max(0, since - (this.#packets - packetsBefore));
    const [sentAt, came] = this.#heard;
    const block = Buffer.alloc(24);
    block.writeUInt32BE(this.source, 0);
    block.writeUInt32BE(Math.min(Math.max(0, expected - this.#packets), 0x7fffff), 4);
    block[4] = Math.min(255, Math.floor((lostSince * 256) / Math.max(1, since)));
    block.writeUInt32BE(this.#highest >>> 0, 8);
    block.writeUInt32BE(this.#jitter >>> 4, 12);
    block.writeUInt32BE(sentAt, 16);
    block.writeUInt32BE(sentAt === 0 ? 0 : (moment(nowMs).middle - came) >>> 0, 20);
    return block;
  }
}

function part(count: number, kind: number, ...bodies: (Uint8Array | number)[]): Buffer {
  const body = Buffer.concat(bodies.map((body) => (typeof body === "number" ? four(body) : body)));
  const head = Buffer.of(0x80 | count, kind, 0, 0);
  head.writeUInt16BE(body.length / 4, 2);
  return Buffer.concat([head, body]);
}

function four(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value >>> 0);
  return bytes;
}

/** Tells how much we have sent and how well the other side reaches us. To be sent every few seconds. */
export function report(sender: { source: number; timestamp: number; packets: number; bytes: number }, received: Received, nowMs = Date.now()): Buffer {
  const block = received.block(nowMs);
  const now = moment(nowMs);
  return Buffer.concat([
    part(block ? 1 : 0, SENDER, sender.source, now.seconds, now.fraction, sender.timestamp, sender.packets, sender.bytes, block ?? Buffer.alloc(0)),
    // A name is required, and an empty one is allowed.
    part(1, DESCRIPTION, sender.source, Buffer.of(1, 0, 0, 0)),
  ]);
}

/** Tells how well the other side reaches us, without sending anything of the same kind ourselves. */
export function receipt(us: number, received: Received, nowMs = Date.now()): Buffer {
  const block = received.block(nowMs);
  return part(block ? 1 : 0, RECEIVER, us, block ?? Buffer.alloc(0));
}

/** Asks for packets once more. */
export const askAgain = (us: number, them: number, numbers: number[]) => part(1, FEEDBACK, us, them, ...numbers.map((number) => Buffer.of(number >> 8, number & 0xff, 0, 0)));

/** Asks for a picture that can be read without those before it. */
export const askForWhole = (us: number, them: number) => part(1, PICTURE_FEEDBACK, us, them);

export interface Told {
  /** When the other side sent this, as it wants to see it again. */
  sentAt?: number;
  /** How much of what we send gets lost, from 0 to 255. */
  lost?: number;
  /** The numbers of packets that they want again. */
  wanted: number[];
  /** They cannot read our pictures until there is a whole one. */
  wantsWhole: boolean;
}

/** Reads all reports of one packet that are about `source`, which is us. What makes no sense is left out. */
export function read(packet: Buffer, source: number): Told {
  const told: Told = { wanted: [], wantsWhole: false };
  for (let rest = packet; rest.length >= 4 && rest[0]! >> 6 === 2; ) {
    const length = 4 * (rest.readUInt16BE(2) + 1);
    if (length > rest.length) break;
    const one = rest.subarray(0, length);
    rest = rest.subarray(length);
    const [count, kind] = [one[0]! & 0x1f, one[1]!];
    let blocks = one.length;
    if (kind === SENDER && one.length >= 28) {
      told.sentAt = ((one.readUInt16BE(10) << 16) | one.readUInt16BE(12)) >>> 0;
      blocks = 28;
    } else if (kind === RECEIVER) blocks = 8;
    else if (kind === FEEDBACK && count === 1 && one.length >= 12 && one.readUInt32BE(8) === source) {
      for (let at = 12; at + 4 <= one.length; at += 4) {
        const first = one.readUInt16BE(at);
        const others = one.readUInt16BE(at + 2);
        told.wanted.push(first);
        for (let bit = 0; bit < 16; bit++) if ((others >> bit) & 1) told.wanted.push((first + bit + 1) & 0xffff);
      }
    } else if (kind === PICTURE_FEEDBACK && (count === 1 || count === 4)) told.wantsWhole = true;
    for (let n = 0; n < count && blocks + 24 <= one.length; n++, blocks += 24) if (one.readUInt32BE(blocks) === source) told.lost = one[blocks + 4]!;
  }
  return told;
}

/** Of time in a report, in µs: where it begins, and between packets. */
const BEGINS_AT = 64_000;
const STEP = 250;
/** So many packets are in one report at most, so that it fits into one packet itself. */
const COVERED = 300;
/** Numbers that are further away are those of somebody who has begun again. */
const FAR = 5000;

/**
 * Tells the other side which packets have come and when, so that it learns how fast the way is. Without this it sends its
 * picture as if the way were a bad one. The form is that of transport-wide congestion control.
 */
export class Arrivals {
  #times = new Map<number, number>();
  #highest: number | undefined;
  /** The first number that no report has covered. */
  #next = 0;
  #reports = 0;

  note(counter: number, nowUs: number): void {
    let number = counter;
    if (this.#highest === undefined) this.#next = number;
    else {
      const ahead = ahead16(counter, this.#highest);
      number = this.#highest + ahead;
      if (Math.abs(ahead) > FAR) {
        this.#times.clear();
        this.#next = number;
      }
    }
    this.#highest = Math.max(this.#highest ?? number, number);
    // It was said to be missing. Reports may overlap, so the next one puts that right.
    this.#next = Math.min(this.#next, number);
    if (!this.#times.has(number)) this.#times.set(number, nowUs);
  }

  /** The report about everything since the last one, or `undefined` if nothing has come. */
  report(us: number, them: number): Buffer | undefined {
    if (this.#times.size === 0) return undefined;
    const numbers = [...this.#times.keys()];
    const first = Math.min(...numbers);
    const begin = Math.max(Math.min(this.#next, first), first - COVERED / 2);
    const end = Math.min(Math.max(...numbers), begin + COVERED - 1);
    const covered = Array.from({ length: end - begin + 1 }, (_, n) => this.#times.get(begin + n));
    for (const number of numbers) if (number <= end) this.#times.delete(number);
    this.#next = end + 1;

    const start = Math.floor(covered.find((came) => came !== undefined)! / BEGINS_AT);
    let time = start * BEGINS_AT;
    const marks: number[] = [];
    const deltas: number[] = [];
    for (const came of covered) {
      if (came === undefined) {
        marks.push(0);
        continue;
      }
      // What is rounded away must not add up.
      const steps = Math.min(Math.max(Math.trunc((came - time) / STEP), -32768), 32767);
      time += steps * STEP;
      const isSmall = steps >= 0 && steps <= 255;
      marks.push(isSmall ? 1 : 2);
      deltas.push(...(isSmall ? [steps] : [(steps >> 8) & 0xff, steps & 0xff]));
    }
    const chunks = chunk(marks).flatMap((two) => [two >> 8, two & 0xff]);
    const about = [(begin >> 8) & 0xff, begin & 0xff, covered.length >> 8, covered.length & 0xff, (start >> 16) & 0xff, (start >> 8) & 0xff, start & 0xff, this.#reports];
    this.#reports = (this.#reports + 1) & 0xff;
    const body = [...about, ...chunks, ...deltas];
    const padding = (4 - (body.length % 4)) % 4;
    for (let left = padding; left > 0; left--) body.push(left === 1 ? padding : 0);
    const whole = part(15, FEEDBACK, us, them, Buffer.from(body));
    if (padding > 0) whole[0]! |= 0x20;
    return whole;
  }
}

/** Many of the same in one, and otherwise seven at a time. */
function chunk(marks: number[]): number[] {
  const chunks: number[] = [];
  for (let at = 0; at < marks.length; ) {
    const other = marks.findIndex((mark, n) => n > at && mark !== marks[at]);
    const same = (other < 0 ? marks.length : other) - at;
    if (same >= 7 || at + same === marks.length) {
      chunks.push((marks[at]! << 13) | same);
      at += same;
    } else {
      chunks.push(marks.slice(at, at + 7).reduce((all, mark, place) => all | (mark << (12 - 2 * place)), 0xc000));
      at += 7;
    }
  }
  return chunks;
}
