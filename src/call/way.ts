/** The way to the other side, through the nearest relay that lets us in. */

import { type Socket, createSocket } from "node:dgram";
import { isIPv4 } from "node:net";
import { ZaloError } from "../errors.ts";
import * as relay from "./relay.ts";

const ECHOES = 7;
const ASK_EVERY = 400;
/** How long relays may take to answer. The best one of those that did within the first part is taken. */
const FIRST_ANSWERS = 300;
const LAST_ANSWER = 4_000;

/** A computer that passes the sound on. */
export interface Relay {
  sound: Address;
  reports: Address;
  /** The service's `tpType`, which goes back as it came. */
  kind: number;
}

export interface Address {
  host: string;
  port: number;
}

export const written = ({ host, port }: Address) => `${host}:${port}`;
const isSame = (a: Address, b: Address) => a.host === b.host && a.port === b.port;

/** Only addresses on the internet: whoever calls us must not make us talk to a device at home. */
export function publicAddress(text: unknown): Address | undefined {
  const [, host, digits] = /^\s*([\d.]+):(\d+)\s*$/.exec(typeof text === "string" ? text : "") ?? [];
  const port = Number(digits);
  if (!host || !isIPv4(host) || !(port > 0 && port < 65536)) return undefined;
  const [a, b] = host.split(".").map(Number) as [number, number];
  const isPrivate = a === 10 || a === 127 || a === 0 || a >= 224 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
  return isPrivate ? undefined : { host, port };
}

/** What both sides need to meet at a relay. The session is a secret: whoever has it can take part. */
export interface Meeting {
  call: number;
  /** Short ids, which only calls use. */
  us: number;
  them: number;
  session: string;
  relays: Relay[];
}

/** How well a relay was reached. */
export interface Reach {
  answers: number;
  ms: number;
}

export class Way {
  readonly #socket: Socket;
  readonly #meeting: Meeting;
  readonly #parties: relay.Parties;
  /** Where all packets go in tests. */
  readonly #through: Address | undefined;
  readonly #tokens: (number | undefined)[];
  readonly reached: Reach[];
  #nearest = 0;
  /** Counts what is told about cameras and sizes. */
  #told = 0;
  #isClosed = false;
  onPacket: ((packet: relay.FromRelay) => void) | undefined;

  private constructor(meeting: Meeting, weCalled: boolean, isRoom: boolean, through: Address | undefined) {
    this.#meeting = meeting;
    this.#parties = { us: meeting.us, them: meeting.them, call: meeting.call, session: meeting.session, weCalled, isRoom };
    this.#through = through;
    this.#tokens = meeting.relays.map(() => undefined);
    this.reached = meeting.relays.map(() => ({ answers: 0, ms: 0 }));
    this.#socket = createSocket("udp4");
    // Nobody waits for a packet, and nobody misses one: a failure is a packet lost on its way.
    this.#socket.on("error", () => {});
  }

  /** Asks all relays and takes the nearest of those that let us in. */
  static async reach(meeting: Meeting, weCalled: boolean, isRoom: boolean, through?: Address): Promise<Way> {
    const way = new Way(meeting, weCalled, isRoom, through);
    try {
      await way.#introduce();
      return way;
    } catch (error) {
      way.close();
      throw error;
    }
  }

  #introduce(): Promise<void> {
    const { relays } = this.#meeting;
    const begun = performance.now();
    this.#socket.on("message", (packet, from) => this.#hear(packet, { host: from.address, port: from.port }, begun));
    const ask = () => {
      // Packets get lost, so both are asked for again until there is an answer.
      const seconds = Math.floor(Date.now() / 1000);
      relays.forEach(({ sound }, n) => {
        this.#send(relay.register(this.#parties), sound);
        for (let echo = 0; echo < ECHOES; echo++) this.#send(relay.echo(n * ECHOES + echo, seconds), sound);
      });
    };
    ask();
    const asking = setInterval(ask, ASK_EVERY);
    return new Promise<void>((resolve, reject) => {
      const looking = setInterval(() => {
        const passed = performance.now() - begun;
        const isKnown = this.#tokens.some((token) => token !== undefined);
        if (!(isKnown && passed >= FIRST_ANSWERS) && passed < LAST_ANSWER) return;
        clearInterval(looking);
        clearInterval(asking);
        if (!isKnown) return reject(new ZaloError("no-reply", "no relay lets us in"));
        // What we sent for a relay that never answered says nothing about how far away it is.
        const far = (n: number) => this.reached[n]!.ms || Infinity;
        this.#nearest = this.#tokens.flatMap((token, n) => (token === undefined ? [] : [n])).sort((a, b) => (far(a) === far(b) ? a - b : far(a) - far(b)))[0]!;
        resolve();
      }, 20);
    });
  }

  #hear(packet: Buffer, from: Address, begun: number): void {
    const read = relay.read(packet);
    if (!read) return;
    const { relays } = this.#meeting;
    if (read.is === "registered") {
      const n = this.#through ? 0 : relays.findIndex(({ sound }) => isSame(sound, from));
      if (n >= 0) this.#tokens[n] = read.token;
    }
    if (read.is === "echo") {
      const reach = this.reached[Math.floor(read.number / ECHOES)];
      if (reach) {
        reach.answers++;
        reach.ms ||= Math.max(1, Math.round(performance.now() - begun));
      }
    }
    // Strangers are not heard.
    const isOurs = this.#through ? isSame(from, this.#through) : isSame(from, this.relay.sound) || isSame(from, this.relay.reports);
    if (isOurs) this.onPacket?.(read);
  }

  get relay(): Relay {
    return this.#meeting.relays[this.#nearest]!;
  }

  get #token(): number {
    return this.#tokens[this.#nearest] ?? 0;
  }

  /** The other side has decided for one. */
  choose(address: Address | undefined): void {
    const n = address ? this.#meeting.relays.findIndex(({ sound }) => isSame(sound, address)) : -1;
    if (n >= 0 && this.#tokens[n] !== undefined) this.#nearest = n;
  }

  /** To be done every now and then, or the routers on the way close it. */
  keepOpen(): void {
    const ping = relay.ping(this.#parties, this.#token);
    const { sound, reports } = this.relay;
    this.#send(ping, sound);
    if (!isSame(sound, reports)) this.#send(ping, reports);
    // In a room it is the only sign that it is still there while nobody speaks.
    if (this.#parties.isRoom) this.#send(relay.echo(0, Math.floor(Date.now() / 1000)), sound);
  }

  sendSound(packet: Buffer): void {
    this.#send(relay.sound(this.#token, packet), this.relay.sound);
  }

  sendReport(packet: Buffer): void {
    this.#send(relay.report(this.#token, packet), this.relay.sound);
  }

  sendPicture(packet: Buffer): void {
    this.#send(relay.picture(this.#token, packet), this.relay.sound);
  }

  sendPictureReport(packet: Buffer): void {
    this.#send(relay.pictureReport(this.#token, packet), this.relay.sound);
  }

  /** Twice, because one may get lost and nobody answers. */
  tellCamera(isOn: boolean): void {
    const packet = relay.camera(this.#parties, this.#token, ++this.#told, isOn);
    this.#send(packet, this.relay.sound);
    this.#send(packet, this.relay.sound);
  }

  want(wanted: [person: number, quality: number][]): void {
    this.#send(relay.want(this.#parties, this.#token, ++this.#told, wanted), this.relay.sound);
  }

  offer(qualities: relay.Quality[]): void {
    this.#send(relay.offer(this.#parties, this.#token, ++this.#told, qualities), this.relay.sound);
  }

  leave(): void {
    this.#send(this.#parties.isRoom ? relay.leave(this.#parties, this.#token) : relay.hangUp(this.#parties), this.relay.sound);
  }

  #send(packet: Buffer, address: Address): void {
    if (this.#isClosed) return;
    const { host, port } = this.#through ?? address;
    this.#socket.send(packet, port, host, () => {});
  }

  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    this.onPacket = undefined;
    // What was sent last still has to go out.
    setTimeout(() => this.#socket.close(), 50);
  }
}
