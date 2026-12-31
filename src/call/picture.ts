/**
 * Encoded pictures as packets. A large one is cut up, and put together again on the other side, where packets come late,
 * twice, in another order or never. Pictures build upon those before them, so that after a loss nothing can be shown
 * until there is a whole one.
 */

import { type Mark, type Packet, type SoundSender, ahead16, begin } from "./rtp.ts";

/** The time in packets counts so fast. */
export const CLOCK = 90_000;
/** Of a picture, in one packet. */
const PART = 1140;
const FIRST = Buffer.of(0x1c, 0x80);
const BETWEEN = Buffer.of(0x1c, 0x00);
const LAST = Buffer.of(0x1c, 0x40);
/** So long is waited for a packet that others have overtaken, in ms. */
const PATIENCE = 150;
/** So many packets are kept at most, about 2 MB. They come from strangers. */
const KEPT = 2048;
/** So many are asked for again at once. */
const ASKED = 64;
/** Only measures how much the way can carry. It has a number like a picture, but nothing to see. */
const MEASURES = 100;

/** Pictures of which codec, and whether they are whole ones. */
const KINDS: Record<number, [codec: Picture["codec"], isWhole: boolean]> = { 97: ["h264", false], 98: ["h264", true], 121: ["hevc", true], 122: ["hevc", false] };

/** Something for the decoder, in the form of Annex B. What is needed to read pictures may come by itself. */
export interface Picture {
  codec: "h264" | "hevc";
  /** It can be read without those before it. */
  isWhole: boolean;
  /** Counts 90,000 a second. */
  timestamp: number;
  bytes: Buffer;
}

/** Turns our pictures into packets. */
export class PictureSender {
  readonly source: number;
  readonly #isRoom: boolean;
  #sequence: number;
  timestamp = 0;
  packets = 0;
  bytes = 0;

  constructor(source: number, sequence: number, isRoom: boolean) {
    this.source = source;
    this.#sequence = sequence & 0xffff;
    this.#isRoom = isRoom;
  }

  /** Sound and pictures are counted together, by `sound`. */
  next(sound: SoundSender, h264: Uint8Array, isWhole: boolean, timestamp: number): { sequence: number; packet: Buffer }[] {
    this.timestamp = timestamp >>> 0;
    const count = Math.ceil(h264.length / PART);
    return Array.from({ length: count }, (_, place) => {
      const sequence = this.#sequence;
      const isLast = place === count - 1;
      const mark = count === 1 ? Buffer.alloc(0) : place === 0 ? FIRST : isLast ? LAST : BETWEEN;
      const part = h264.subarray(place * PART, (place + 1) * PART);
      const packet = Buffer.concat([begin(isWhole ? 98 : 97, isLast, sequence, this.timestamp, this.source), sound.count(this.#isRoom ? sequence : undefined), mark, part]);
      this.#sequence = (sequence + 1) & 0xffff;
      this.packets++;
      this.bytes += mark.length + part.length;
      return { sequence, packet };
    });
  }
}

interface Part {
  codec: Picture["codec"];
  isWhole: boolean;
  timestamp: number;
  arrived: number;
  /** It came only to be counted. */
  isEmpty: boolean;
  payload: Buffer;
}

const begins = (payload: Buffer, mark: Buffer) => payload[0] === mark[0] && payload[1] === mark[1];
/** Annex B begins with zeros, so this cannot be taken for a small picture. */
const isAfterFirst = ({ payload }: Part) => begins(payload, BETWEEN) || begins(payload, LAST);

/** Puts the pictures of the other side together. Times are in ms, of any clock that only goes forward. */
export class Assembler {
  /** By their number, which goes on where the one in the packet begins again. */
  #parts = new Map<number, Part>();
  #highest: number | undefined;
  /** The number the next picture begins with. */
  #next = 0;
  /** Whether pictures can be read, because none has been missed since the last whole one. */
  #follows = false;

  /** Whether it belongs to a picture at all. */
  put(packet: Packet, now: number, sequence = packet.sequence): boolean {
    const isEmpty = packet.kind === MEASURES;
    const kind = isEmpty ? KINDS[97] : KINDS[packet.kind];
    if (!kind) return false;
    if (this.#highest === undefined) {
      if (isEmpty) return true;
      this.#next = sequence;
    }
    // The nearest one with these 16 bits.
    const number = this.#highest === undefined ? sequence : this.#highest + ahead16(sequence, this.#highest);
    if (number < this.#next) return true;
    this.#highest = Math.max(this.#highest ?? number, number);
    if (!this.#parts.has(number)) {
      this.#parts.set(number, { codec: kind[0], isWhole: kind[1], timestamp: packet.timestamp, arrived: now, isEmpty, payload: isEmpty ? Buffer.alloc(0) : Buffer.from(packet.payload) });
    }
    if (this.#parts.size > KEPT) {
      this.#parts.clear();
      this.#next = number + 1;
      this.#follows = false;
    }
    return true;
  }

  /** The next picture that can be read, if all of it is here. */
  next(now: number): Picture | undefined {
    while (true) {
      while (this.#parts.get(this.#next)?.isEmpty) this.#parts.delete(this.#next++);
      if (!this.#follows) this.#findWhole();
      const end = this.#endOf(this.#next);
      if (typeof end === "number") {
        this.#follows = true;
        return this.#take(end);
      }
      if (end === "unknown") {
        // Whatever came later has been waiting for it since then.
        let gap = this.#next;
        while (this.#parts.has(gap)) gap++;
        let since = Infinity;
        for (const [number, part] of this.#parts) if (number > gap) since = Math.min(since, part.arrived);
        if (now - since < PATIENCE || since === Infinity) return undefined;
      }
      // Something is lost for good. A hole is passed at once, however large it is.
      this.#follows = false;
      this.#next = Math.min(...[...this.#parts.keys()].filter((number) => number > this.#next), this.#highest! + 1);
      this.#forgetBefore(this.#next);
      if (this.#parts.size === 0) return undefined;
    }
  }

  /** Whether the other side has to send a whole picture before anything can be shown again. */
  get needsWhole(): boolean {
    return this.#highest !== undefined && !this.#follows;
  }

  /** What could still help if it was sent again. */
  get missing(): number[] {
    const missing: number[] = [];
    for (let number = this.#next; number < (this.#highest ?? 0) && missing.length < ASKED; number++) if (!this.#parts.has(number)) missing.push(number & 0xffff);
    return missing;
  }

  #forgetBefore(first: number): void {
    for (const number of this.#parts.keys()) if (number < first) this.#parts.delete(number);
  }

  /** Goes to the first one that stands by itself. */
  #findWhole(): void {
    let first = Infinity;
    for (const [number, part] of this.#parts) if (part.isWhole && !isAfterFirst(part)) first = Math.min(first, number);
    if (first === Infinity) return;
    this.#next = first;
    this.#forgetBefore(first);
  }

  /** The last number of the picture. `unknown`: something is not here yet. `never`: this is no picture, or one that cannot be read. */
  #endOf(first: number): number | "unknown" | "never" {
    const part = this.#parts.get(first);
    if (!part) return "unknown";
    if ((!this.#follows && !part.isWhole) || isAfterFirst(part)) return "never";
    if (!begins(part.payload, FIRST)) return first;
    for (let number = first + 1; ; number++) {
      const next = this.#parts.get(number);
      if (!next) return "unknown";
      if (next.isEmpty) continue;
      if (!isAfterFirst(next) || next.timestamp !== part.timestamp) return "never";
      if (begins(next.payload, LAST)) return number;
    }
  }

  #take(last: number): Picture {
    const parts: Part[] = [];
    for (let number = this.#next; number <= last; number++) {
      const part = this.#parts.get(number)!;
      this.#parts.delete(number);
      if (!part.isEmpty) parts.push(part);
    }
    this.#next = last + 1;
    const { codec, isWhole, timestamp } = parts[0]!;
    return { codec, isWhole, timestamp, bytes: Buffer.concat(parts.length > 1 ? parts.map(({ payload }) => payload.subarray(2)) : [parts[0]!.payload]) };
  }
}

/**
 * The relay may change to another size at any time. Its packets have numbers of their own and begin with a whole picture,
 * and some of the size before may still come late.
 */
export class Lane {
  #known: { lane: number; latest: number } | undefined;

  /** Whether the packet is of use, and whether it begins another size. */
  follow({ layer, target }: Mark, time: number): "same" | "new" | "useless" {
    if (layer % 3 > target % 3) return "useless";
    const lane = layer - (layer % 3) + (target % 3);
    const ahead = this.#known ? (time - this.#known.latest) | 0 : 1;
    if (this.#known?.lane === lane) {
      if (ahead > 0) this.#known.latest = time;
      return "same";
    }
    if (ahead <= 0) return "useless";
    this.#known = { lane, latest: time };
    return "new";
  }
}
