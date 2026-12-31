/** What the relay between two people understands. See docs/protocol/calls.md. Its own numbers are little endian. */

const REQUEST = 1;
const ANSWER = 2;
/** The second byte of what registers us, and of the answer. */
const REGISTER = [0x7e, 0x7f];
const PLAIN = 1;
const HEADER = 21;

const PING = 2;
/** Somebody is no longer in the room, or nobody is. */
const LEFT = 3;
const ECHO = 5;
const CALLER = 11;
const CALLED = 12;
const DURING_CALL = 32;
const ROOM = 50;
const HANG_UP = 9;
/** Which sizes of a picture somebody has, and which ones somebody wants. */
const OFFERED = 12;
const WANTED = 13;
/** An echo belongs to no call, so it carries these two instead. */
const ECHO_FROM = 0x003e9765;
const ECHO_TOKEN = 0x012f833c;

/** Who takes part in a call, as the relay knows them. */
export interface Parties {
  /** Short ids, which the service tells when it is asked for a call. */
  us: number;
  them: number;
  call: number;
  /** The secret that both sides show to the relay. */
  session: string;
  weCalled: boolean;
  /** There may be more than two. `them` and `call` mean nothing to the relay then. */
  isRoom: boolean;
}

const u16 = (value: number) => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
};
const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
};

function request(kind: number, number: number, from: number, token: number, command: number, part: number, ...rest: Uint8Array[]): Buffer {
  return Buffer.concat([Buffer.of(REQUEST, kind), u32(0), u32(number), u32(from), u32(token), u16(command), Buffer.of(part), ...rest]);
}

const words = (text: string) => Buffer.concat([u16(Buffer.byteLength(text)), Buffer.from(text)]);

/** Tells the relay that we take part in the call. To be repeated until it answers. */
export function register(who: Parties): Buffer {
  const [part, call, them] = who.isRoom ? [4, 0, 0] : [2, who.call, who.them];
  return request(REGISTER[0]!, 0, who.us, 0, who.weCalled ? CALLER : CALLED, part, u32(call), u32(them), words(who.session));
}

/** Comes back as it is, which tells how far away the relay is. */
export const echo = (number: number, seconds: number) => request(PLAIN, number, ECHO_FROM, ECHO_TOKEN, ECHO, 0, words(String(seconds)));

/** Keeps the way through the routers open. */
export const ping = (who: Parties, token: number) => request(PLAIN, 0, who.us, token, PING, 1, words(who.session));

/** Only here the length has four bytes. */
export const hangUp = (who: Parties) => request(PLAIN, 0, who.us, who.call, DURING_CALL, HANG_UP, u32(Buffer.byteLength(who.session)), Buffer.from(who.session));

/** We go, and the others stay. A 1 for the part would end the call for all of them. */
export const leave = (who: Parties, token: number) => request(REGISTER[0]!, 0, who.us, token, LEFT, 0, u32(who.call));

/** One size in which a picture can be had. */
export interface Quality {
  id: number;
  kbit: number;
  width: number;
  height: number;
}

const list = (entries: Buffer[]) => {
  const body = Buffer.concat([Buffer.of(entries.length), ...entries]);
  return Buffer.concat([u16(body.length), body]);
};

/** Tells everybody in the room in which sizes our picture comes, the smallest first. */
export const offer = (who: Parties, token: number, number: number, qualities: Quality[]) =>
  request(PLAIN, number, who.us, token, DURING_CALL, OFFERED, list(qualities.map(({ id, kbit, width, height }) => Buffer.concat([Buffer.of(id), u32(kbit), u16(width), u16(height)]))));

/** Asks for the pictures of these people, each in the size with that id. Nothing comes without it. */
export const want = (who: Parties, token: number, number: number, wanted: [person: number, quality: number][]) =>
  request(PLAIN, number, who.us, token, DURING_CALL, WANTED, list(wanted.map(([person, quality]) => Buffer.concat([u32(person), Buffer.of(quality)]))));

/** Tells the other side whether there is a picture of us. `number` counts these. */
export const camera = (who: Parties, token: number, number: number, isOn: boolean) => request(PLAIN, number, who.us, token, DURING_CALL, isOn ? 7 : 8, u32(4), u32(0));

const wrap = (kind: number) => (token: number, inner: Uint8Array) => Buffer.concat([Buffer.of(kind), u32(token), inner]);
export const sound = wrap(0x03);
export const picture = wrap(0x0d);
export const report = wrap(0x05);
export const pictureReport = wrap(0x0f);

export type FromRelay =
  /** We take part. The token goes with everything that we send. */
  | { is: "registered"; token: number }
  | { is: "refused"; code: number }
  | { is: "echo"; number: number }
  /** Sound or a picture. */
  | { is: "media"; packet: Buffer }
  | { is: "report"; packet: Buffer }
  /** Everybody who is in the room now. */
  | { is: "room"; people: number[] }
  /** One of them went, or was put out. */
  | { is: "left"; who: number }
  /** The call is over for all. */
  | { is: "ended" }
  /** Somebody in the room tells in which sizes their picture comes, the smallest first. */
  | { is: "offers"; who: number; ids: number[] };

/** `undefined` for what we do not know, and for whatever strangers may send us. */
export function read(packet: Buffer): FromRelay | undefined {
  const kind = packet[0] ?? 0;
  if ((kind === REQUEST || kind === ANSWER) && packet.length >= HEADER) return readAnswer(packet);
  // One byte of the relay, or its token as well.
  if (kind >= 0x03 && kind <= 0x10) {
    // It is not certain which reports have a token before them, but they tell their own length.
    for (const start of [1, 5]) if (isReport(packet.subarray(start))) return { is: "report", packet: packet.subarray(start) };
    const start = [0x04, 0x07, 0x0e].includes(kind) ? 1 : [0x03, 0x0d].includes(kind) ? 5 : undefined;
    const inner = start === undefined ? undefined : packet.subarray(start);
    return inner && inner.length > 12 && inner[0]! >> 6 === 2 ? { is: "media", packet: inner } : undefined;
  }
  return isReport(packet) ? { is: "report", packet } : undefined;
}

function isReport(inner: Buffer): boolean {
  return inner.length >= 4 && inner[0]! >> 6 === 2 && inner[1]! >= 200 && inner[1]! <= 207 && 4 * (inner.readUInt16BE(2) + 1) <= inner.length;
}

function readAnswer(packet: Buffer): FromRelay | undefined {
  const command = packet.readUInt16LE(18);
  const part = packet[20];
  const isAnswer = packet[0] === ANSWER;
  if (command === ECHO && packet[1] === PLAIN) return { is: "echo", number: packet.readUInt32LE(6) };
  if (!isAnswer && command === DURING_CALL && part === OFFERED) {
    const count = packet[HEADER + 2] ?? 0;
    const ids = Array.from({ length: count }, (_, n) => packet[HEADER + 3 + n * 9]).filter((id) => id !== undefined);
    return { is: "offers", who: packet.readUInt32LE(10), ids };
  }
  if (isAnswer && command === ROOM) {
    const people = packet.subarray(HEADER);
    if (people.length % 4 !== 0) return undefined;
    return { is: "room", people: Array.from({ length: people.length / 4 }, (_, n) => people.readUInt32LE(n * 4)) };
  }
  if (isAnswer && command === LEFT) {
    if (part === 1) return { is: "ended" };
    // By themselves, put out, or their connection is gone.
    return part === 0 || part === 2 || part === 98 ? { is: "left", who: packet.readUInt32LE(10) } : undefined;
  }
  if (!REGISTER.includes(packet[1]!) || (command !== CALLER && command !== CALLED) || packet.length < HEADER + 4) return undefined;
  const code = packet.readInt32LE(HEADER);
  if (code !== 0) return { is: "refused", code };
  // Behind it is our own address, which is told to nobody.
  return packet.length >= HEADER + 12 ? { is: "registered", token: packet.readUInt32LE(HEADER + 8) } : undefined;
}
