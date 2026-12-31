/** Sound and pictures while a call goes on: everything between encoded frames and the relay. */

import { randomBytes, randomInt } from "node:crypto";
import { type NextSound, Order } from "./order.ts";
import { Assembler, CLOCK, Lane, type Picture, PictureSender } from "./picture.ts";
import type { FromRelay } from "./relay.ts";
import * as rtcp from "./rtcp.ts";
import * as rtp from "./rtp.ts";
import type { Way } from "./way.ts";

const FRAME_MS = 20;
const PING_EVERY = 400;
const REPORT_EVERY = 2_000;
const ACKNOWLEDGE_EVERY = 200;
/** Without anything from the other side for this long, it is over. */
const SILENT_FOR = 20_000;
/** How many packets can be asked for again: two seconds of sound, and about one of pictures. */
const SOUNDS_KEPT = 100;
const PICTURES_KEPT = 256;
/** More people than that never speak at once. */
const MOST_VOICES = 16;
const MOST_FACES = 8;
/** So long nothing comes before there is no picture any more. */
const GONE_AFTER = 3_000;
const ASK_AGAIN_EVERY = 40;
const ASK_WHOLE_EVERY = 600;
const RECEIPT_EVERY = 1_000;
const WANT_EVERY = 1_000;
/** 20 ms of silence, as Opus writes it. */
const SILENCE = Buffer.of(0xf8, 0xff, 0xfe);

export interface TalkEvents {
  /** Every 20 ms for each one who speaks, by the short id in a room and 0 between two. */
  sound(who: number, sound: NonNullable<NextSound>): void;
  picture(who: number, picture: Picture): void;
  /** The other side cannot read our pictures until there is a whole one. */
  wantsWhole(): void;
  /** How much of what we send gets lost, from 0 to 1. */
  loss(part: number): void;
  /** The first sound has come. */
  heard(): void;
  people(there: number[]): void;
  left(who: number): void;
  ended(): void;
  lost(): void;
}

interface Voice {
  order: Order;
  received: rtcp.Received;
  heardAt: number;
}

interface Face {
  assembler: Assembler;
  received: rtcp.Received;
  lane: Lane;
  /** In which sizes there is a picture, the smallest first. */
  offers: number[];
  last: number;
  asked: { again: number; whole: number; receipt: number };
}

export class Talk {
  readonly #way: Way;
  readonly #events: TalkEvents;
  readonly #isRoom: boolean;
  readonly #us: number;
  readonly #sender: rtp.SoundSender;
  readonly #pictures: PictureSender;
  /** About our own pictures, for which nothing of theirs is counted. */
  readonly #noPictures = new rtcp.Received(CLOCK);
  readonly #sounds = new Map<number, Buffer>();
  readonly #sent = new Map<number, Buffer>();
  readonly #voices = new Map<number, Voice>();
  readonly #faces = new Map<number, Face>();
  readonly #arrivals = new rtcp.Arrivals();
  readonly #timers: NodeJS.Timeout[] = [];
  readonly #waiting: Uint8Array[] = [];
  readonly #begun = performance.now();
  #frames = 0;
  #heardAt = performance.now();
  #hasHeard = false;
  #wantedAt = -Infinity;
  #size: { width: number; height: number } | undefined;
  isMuted = false;
  isHeld = false;

  constructor(way: Way, us: number, isRoom: boolean, events: TalkEvents) {
    this.#way = way;
    this.#events = events;
    this.#isRoom = isRoom;
    this.#us = us;
    // Sound and pictures have the same source, and in a room everybody is known by it.
    const source = isRoom ? us : randomBytes(4).readUInt32BE();
    this.#sender = new rtp.SoundSender(source, randomInt(65536), randomBytes(4).readUInt32BE());
    this.#pictures = new PictureSender(source, randomInt(65536), isRoom);
    way.onPacket = (packet) => this.#hear(packet);
    const every = (ms: number, what: () => void) => this.#timers.push(setInterval(what, ms));
    every(FRAME_MS / 2, () => this.#tick());
    every(PING_EVERY, () => way.keepOpen());
    every(REPORT_EVERY, () => this.#report());
    every(ACKNOWLEDGE_EVERY, () => this.#acknowledge());
  }

  close(): void {
    this.#timers.forEach(clearInterval);
    this.#way.onPacket = undefined;
  }

  /** Waits for its turn. Returns how many ms of sound wait. */
  sendSound(opus: Uint8Array): number {
    if (!this.isMuted && !this.isHeld) this.#waiting.push(Buffer.from(opus));
    return this.#waiting.length * FRAME_MS;
  }

  clearSound(): void {
    this.#waiting.length = 0;
  }

  sendPicture(h264: Uint8Array, isWhole: boolean, timestampMs: number, size?: { width: number; height: number }): void {
    if (this.isHeld) return;
    this.#size = size ?? this.#size;
    for (const { sequence, packet } of this.#pictures.next(this.#sender, h264, isWhole, Math.round(timestampMs * (CLOCK / 1000)))) {
      keep(this.#sent, sequence, packet, PICTURES_KEPT);
      this.#way.sendPicture(packet);
    }
  }

  /** Timers of JavaScript come late, so this catches up with the clock. */
  #tick(): void {
    const now = performance.now();
    const due = Math.floor((now - this.#begun) / FRAME_MS);
    // After a halt of the computer there is no use in making up for everything.
    if (due - this.#frames > 50) this.#frames = due - 1;
    for (; this.#frames < due; this.#frames++) this.#frame();
    if (now - this.#heardAt > SILENT_FOR) return this.#events.lost();
    for (const [who, face] of this.#faces) this.#look(who, face, now);
    if (this.#isRoom && now - this.#wantedAt >= WANT_EVERY) this.#want(now);
  }

  #frame(): void {
    const opus = this.isMuted || this.isHeld ? undefined : this.#waiting.shift();
    const { sequence, packet } = this.#sender.next(opus ?? SILENCE, this.#sounds.size === 0);
    keep(this.#sounds, sequence, packet, SOUNDS_KEPT);
    this.#way.sendSound(packet);
    for (const [who, voice] of this.#voices) {
      const sound = voice.order.take();
      if (sound && !this.isHeld) this.#events.sound(who, sound);
    }
  }

  #hear(packet: FromRelay): void {
    switch (packet.is) {
      case "media":
        this.#take(packet.packet);
        break;
      case "report":
        this.#read(packet.packet);
        break;
      case "room":
        this.#keepFaces((who) => packet.people.includes(who));
        this.#events.people(packet.people);
        // Whoever is new has to see something that stands by itself.
        this.#offer();
        this.#events.wantsWhole();
        break;
      case "offers":
        if (packet.who !== this.#us) {
          const face = this.#faceOf(packet.who);
          if (face && face.offers.join() !== packet.ids.join()) {
            face.offers = packet.ids;
            this.#wantedAt = -Infinity;
          }
        }
        break;
      case "left":
        this.#keepFaces((who) => who !== packet.who);
        this.#voices.delete(packet.who);
        this.#events.left(packet.who);
        break;
      case "ended":
        return this.#events.ended();
      case "echo":
        // Alone in a room nothing else comes. Between two the other side has to be heard.
        if (!this.#isRoom) return;
        break;
      default:
        return;
    }
    this.#heardAt = performance.now();
  }

  #take(bytes: Buffer): void {
    const packet = rtp.read(bytes);
    if (!packet) return;
    const now = performance.now();
    if (packet.counter !== undefined) this.#arrivals.note(packet.counter, Math.round((now - this.#begun) * 1000));
    const who = this.#isRoom ? packet.source : 0;
    if (packet.kind === rtp.OPUS) {
      const voice = this.#voiceOf(who);
      voice.heardAt = now;
      voice.received.note(packet.source, packet.sequence, packet.timestamp, now);
      voice.order.put(packet.sequence, Buffer.from(packet.payload));
      if (!this.#hasHeard) this.#events.heard();
      this.#hasHeard = true;
      return;
    }
    const face = this.#faceOf(who);
    if (!face) return;
    let { sequence } = packet;
    if (packet.mark) {
      const lane = face.lane.follow(packet.mark, packet.timestamp);
      if (lane === "useless") return;
      if (lane === "new") face.assembler = new Assembler();
      ({ sequence } = packet.mark);
    }
    if (!face.assembler.put(packet, now, sequence)) return;
    face.last = now;
    face.received.note(packet.source, packet.sequence, packet.timestamp, now);
  }

  #voiceOf(who: number): Voice {
    let voice = this.#voices.get(who);
    if (!voice) {
      if (this.#voices.size >= MOST_VOICES) {
        // Whoever has been silent for the longest time makes room.
        const [oldest] = [...this.#voices].sort(([, a], [, b]) => a.heardAt - b.heardAt)[0]!;
        this.#voices.delete(oldest);
      }
      voice = { order: new Order(), received: new rtcp.Received(), heardAt: 0 };
      this.#voices.set(who, voice);
    }
    return voice;
  }

  #faceOf(who: number): Face | undefined {
    let face = this.#faces.get(who);
    if (!face && this.#faces.size < MOST_FACES) {
      const asked = { again: -Infinity, whole: -Infinity, receipt: -Infinity };
      face = { assembler: new Assembler(), received: new rtcp.Received(CLOCK), lane: new Lane(), offers: [], last: -Infinity, asked };
      this.#faces.set(who, face);
    }
    return face;
  }

  #keepFaces(isThere: (who: number) => boolean): void {
    for (const who of this.#faces.keys()) if (!isThere(who)) this.#faces.delete(who);
  }

  /** Goes on with whatever is complete, and says what the other side has to be told. */
  #look(who: number, face: Face, now: number): void {
    if (now - face.last > GONE_AFTER) return;
    const { assembler, received, asked } = face;
    for (let picture = assembler.next(now); picture; picture = assembler.next(now)) if (!this.isHeld) this.#events.picture(who, picture);
    const them = received.source;
    if (them === undefined) return;
    const us = this.#sender.source;
    if (now - asked.receipt >= RECEIPT_EVERY) {
      asked.receipt = now;
      this.#way.sendPictureReport(rtcp.receipt(us, received));
    }
    const { missing } = assembler;
    if (assembler.needsWhole) this.askForWhole(who);
    else if (missing.length > 0 && now - asked.again >= ASK_AGAIN_EVERY) {
      asked.again = now;
      this.#way.sendPictureReport(rtcp.askAgain(us, them, missing));
    }
  }

  /** For a decoder that has lost its way. */
  askForWhole(who = 0): void {
    const face = this.#faces.get(who);
    const now = performance.now();
    if (face?.received.source === undefined || now - face.asked.whole < ASK_WHOLE_EVERY) return;
    face.asked.whole = now;
    this.#way.sendPictureReport(rtcp.askForWhole(this.#sender.source, face.received.source));
  }

  /** Whose picture we want in which size. One alone gets the largest, and of several the second largest is enough. */
  #want(now: number): void {
    const offered = [...this.#faces].filter(([, { offers }]) => offers.length > 0);
    if (offered.length === 0) return;
    this.#wantedAt = now;
    this.#way.want(offered.map(([who, { offers }]) => [who, offers[Math.max(0, offers.length - (offered.length > 1 ? 2 : 1))]!]));
  }

  #offer(): void {
    if (this.#isRoom && this.#size) this.#way.offer([{ id: 0, kbit: 600, ...this.#size }]);
  }

  #read(packet: Buffer): void {
    const told = rtcp.read(packet, this.#sender.source);
    for (const number of told.wanted.slice(0, 64)) resend(this.#sent.get(number), (again) => this.#way.sendPicture(again));
    for (const number of told.wanted.slice(0, 16)) resend(this.#sounds.get(number), (again) => this.#way.sendSound(again));
    const [first] = this.#voices.values();
    // In a room it is not told whose report this is.
    if (told.sentAt !== undefined) first?.received.heard(told.sentAt);
    if (told.wantsWhole) this.#events.wantsWhole();
    if (told.lost !== undefined) this.#events.loss(told.lost / 256);
  }

  #report(): void {
    const [first, ...others] = this.#voices.values();
    const about = [rtcp.report(this.#sender, first?.received ?? new rtcp.Received()), ...others.map(({ received }) => rtcp.receipt(this.#sender.source, received))];
    this.#way.sendReport(Buffer.concat(about));
    if (this.#pictures.packets === 0) return;
    this.#way.sendPictureReport(rtcp.report(this.#pictures, this.#noPictures));
    this.#offer();
  }

  #acknowledge(): void {
    const [first] = this.#voices.values();
    for (let report = this.#next(first); report; report = this.#next(first)) this.#way.sendReport(report);
  }

  #next(first: Voice | undefined): Buffer | undefined {
    return this.#arrivals.report(this.#sender.source, first?.received.source ?? 0);
  }
}

function keep(kept: Map<number, Buffer>, sequence: number, packet: Buffer, most: number): void {
  kept.delete(sequence);
  kept.set(sequence, packet);
  if (kept.size > most) kept.delete(kept.keys().next().value!);
}

function resend(packet: Buffer | undefined, send: (packet: Buffer) => void): void {
  if (packet) send(packet);
}
