/**
 * Sessions between two devices for end-to-end encrypted conversations: the Double Ratchet with X3DH, as Signal has
 * published them, in the form of version 3. The service only gives other names to the purposes of its keys.
 *
 * Whoever writes first takes a {@link Bundle} of the other side from the server and begins a {@link RatchetSession}.
 * The other side begins its own from the first message. After that every message has a key of its own.
 */

import { timingSafeEqual } from "node:crypto";
import { ZaloError, malformed } from "../errors.ts";
import * as cbc from "./cbc.ts";
import { KeyPair, isSignedBy, marked, readPublic, signWith } from "./curve.ts";
import { derive, mac } from "./kdf.ts";
import { bytesField, fields, numberField } from "./records.ts";

const FIRST = "ZaloText";
const TURN = "ZaloRatchet";
const MESSAGE = "ZaloMessageKeys";

/** Written by version 3, and readable for it. */
const VERSION = 0x33;
const PROOF = 8;
const ZEROS = Buffer.alloc(32);
/** Messages that may be missing before one that arrives. */
export const MOST_MISSING = 2000;
/** Keys for them that are kept, of one direction. */
const MOST_KEPT = 2000;
const MOST_CHAINS = 5;
/** Sessions that were replaced, in case something of them is still on its way. */
const MOST_OLD = 20;

/** What this device is known by. */
export interface Identity {
  keys: KeyPair;
  /** Tells apart what the same device was before and after it was set up again. */
  registration: number;
}

/** What the server hands out about a device. Public keys have the mark of their kind. */
export interface Bundle {
  registration: number;
  identity: Uint8Array;
  signed: { id: number; key: Uint8Array };
  signature: Uint8Array;
  /** Each only once. There may be none left. */
  once?: { id: number; key: Uint8Array };
}

/** Finds the keys of ours that a first message names. */
export interface PreKeys {
  signed(id: number): KeyPair | undefined;
  once(id: number): KeyPair | undefined;
}

export interface Sealed {
  /** `first`: the other side can begin a session with it. */
  kind: "usual" | "first";
  bytes: Buffer;
}

/** The number before the bytes, as messages have it. */
export const sealedNumber = (sealed: Sealed) => (sealed.kind === "first" ? 3 : 1);

export interface Opened {
  plain: Buffer;
  /** The one-time key of ours that must not be used again. */
  used: number | undefined;
}

/** Keys are kept as base64, so that a state is plain JSON. */
type Text = string;
const text = (bytes: Uint8Array): Text => Buffer.from(bytes).toString("base64");
const raw = (key: Text) => Buffer.from(key, "base64");

/** Keys that follow from each other, for one direction. */
interface Chain {
  /** `null` once the other side has moved on, when only the kept ones are good. */
  key: Text | null;
  next: number;
  /** Of messages that have not arrived. */
  kept: [place: number, key: Text][];
}

interface State {
  theirs: Text;
  /** The key that whoever began it made for it, which names the session. */
  base: Text;
  root: Text;
  ours: Text;
  turnedTo: Text;
  previous: number;
  sending: Chain | null;
  receiving: [of: Text, chain: Chain][];
  /** What the other side needs until it has answered. */
  pending: { signed: number; once: number | null } | null;
}

interface Kept {
  registration: number;
  now: State;
  old: State[];
}

/** Everything between this device and another one. What it keeps are secrets. */
export class RatchetSession {
  #kept: Kept;

  private constructor(kept: Kept) {
    this.#kept = kept;
  }

  /** Begins one with a device that may not even be there. Refuses a bundle that the other side has not signed. */
  static begin(us: Identity, them: Bundle): RatchetSession {
    const theirs = readPublic(them.identity);
    const signed = readPublic(them.signed.key);
    if (!isSignedBy(theirs, them.signed.key, them.signature)) throw malformed("the keys of the other side are not signed by it");
    const base = KeyPair.random();
    const shared = [us.keys.agree(signed), base.agree(theirs), base.agree(signed)];
    if (them.once) shared.push(base.agree(readPublic(them.once.key)));
    const state: State = {
      theirs: text(theirs),
      base: text(base.bare),
      root: firstRoot(shared),
      ours: text(KeyPair.random().secret),
      turnedTo: text(signed),
      previous: 0,
      sending: null,
      receiving: [],
      pending: { signed: them.signed.id, once: them.once?.id ?? null },
    };
    state.sending = turn(state, state.turnedTo);
    return new RatchetSession({ registration: them.registration, now: state, old: [] });
  }

  /**
   * Begins one from the first message of the other side, and opens it. With `known`, that one stays in case something
   * of it is still on its way. `known` itself is not changed.
   */
  static answer(known: RatchetSession | undefined, us: Identity, keys: PreKeys, message: Uint8Array): { session: RatchetSession } & Opened {
    const first = readFirst(message);
    // It comes with every message until they have heard from us.
    if (known && known.#states().some((state) => state.base === text(first.base))) {
      const session = known.clone();
      return { session, plain: session.open(us, first.message), used: undefined };
    }
    const signed = keys.signed(first.signed);
    const once = first.once === undefined ? undefined : keys.once(first.once);
    if (!signed || (first.once !== undefined && !once)) throw malformed("the message was sealed for keys that are gone");
    const shared = [signed.agree(first.identity), us.keys.agree(first.base), signed.agree(first.base)];
    if (once) shared.push(once.agree(first.base));
    const state: State = {
      theirs: text(first.identity),
      base: text(first.base),
      root: firstRoot(shared),
      ours: text(signed.secret),
      turnedTo: text(signed.bare),
      previous: 0,
      sending: null,
      receiving: [],
      pending: null,
    };
    const plain = openWith(state, us, first.message);
    const old = known ? known.clone().#states().slice(0, MOST_OLD) : [];
    const session = new RatchetSession({ registration: first.registration, now: state, old });
    return { session, plain, used: first.once };
  }

  static fromJSON(kept: string): RatchetSession {
    let value: Kept | undefined;
    try {
      value = JSON.parse(kept) as Kept;
    } catch (cause) {
      throw malformed("a damaged session", cause);
    }
    if (typeof value?.registration !== "number" || !value.now?.root || !Array.isArray(value.old)) throw malformed("a damaged session");
    return new RatchetSession(value);
  }

  /** To be kept where nobody else can read it. */
  toJSON(): string {
    return JSON.stringify(this.#kept);
  }

  clone(): RatchetSession {
    return new RatchetSession(structuredClone(this.#kept));
  }

  /** Keeps what was there before a new one was begun by us. */
  after(known: RatchetSession): this {
    this.#kept.old = known.clone().#states().slice(0, MOST_OLD);
    return this;
  }

  #states(): State[] {
    return [this.#kept.now, ...this.#kept.old];
  }

  /** Of the other side. */
  get registration(): number {
    return this.#kept.registration;
  }

  /** Whom it is with. If this changes, it is another device or somebody else. */
  get identity(): Buffer {
    return marked(raw(this.#kept.now.theirs));
  }

  seal(us: Identity, plain: Uint8Array): Sealed {
    const state = this.#kept.now;
    if (!state.sending) throw malformed("this session cannot send yet");
    const [place, key] = step(state.sending);
    const keys = messageKeys(key);
    const message = Buffer.concat([
      Buffer.of(VERSION),
      bytesField(1, new KeyPair(raw(state.ours)).public),
      numberField(2, place),
      numberField(3, state.previous),
      bytesField(4, cbc.seal(keys.cipher, plain, keys.iv)),
    ]);
    const theirs = marked(raw(state.theirs));
    const usual = Buffer.concat([message, prove(keys.proof, us.keys.public, theirs, message)]);
    const { pending } = state;
    if (!pending) return { kind: "usual", bytes: usual };
    const bytes = Buffer.concat([
      Buffer.of(VERSION),
      numberField(5, us.registration),
      pending.once === null ? Buffer.alloc(0) : numberField(1, pending.once),
      numberField(6, pending.signed),
      bytesField(2, marked(raw(state.base))),
      bytesField(3, us.keys.public),
      bytesField(4, usual),
    ]);
    return { kind: "first", bytes };
  }

  /** Opens a usual message. Nothing changes if it cannot be opened. */
  open(us: Identity, message: Uint8Array): Buffer {
    const kept = this.#kept;
    let failed: unknown;
    const states = this.#states();
    for (const [place, state] of states.entries()) {
      const tried = structuredClone(state);
      try {
        const plain = openWith(tried, us, message);
        // The other side still uses this one, so it is what we answer with.
        kept.old = states.filter((_, other) => other !== place);
        kept.now = tried;
        return plain;
      } catch (error) {
        failed ??= error;
      }
    }
    throw failed;
  }
}

/** Whom the first message is from, before it is opened. */
export function senderOf(first: Uint8Array): Buffer {
  return marked(readFirst(first).identity);
}

/** Signs a key that lies at the server. */
export function signPreKey(us: Identity, key: KeyPair): Buffer {
  return signWith(us.keys, key.public);
}

function step(chain: Chain): [number, Text] {
  if (chain.key === null) throw malformed("the other side has moved on");
  const key = raw(chain.key);
  const place = chain.next++;
  chain.key = text(mac(key, Buffer.of(2)));
  return [place, text(mac(key, Buffer.of(1)))];
}

/** Keeps the keys of everything before `place`. */
function skipTo(chain: Chain, place: number): void {
  if (chain.key === null || place <= chain.next) return;
  if (place - chain.next > MOST_MISSING) throw new ZaloError("too-large", "too many messages are missing");
  while (chain.next < place) chain.kept.push(step(chain));
  chain.kept.splice(0, Math.max(0, chain.kept.length - MOST_KEPT));
}

function take(chain: Chain, place: number): Text {
  if (place < chain.next) {
    const at = chain.kept.findIndex(([kept]) => kept === place);
    // Whatever has been opened once cannot be opened again.
    if (at < 0) throw malformed("this message was opened before");
    return chain.kept.splice(at, 1)[0]![1];
  }
  skipTo(chain, place);
  return step(chain)[1];
}

/** Mixes an agreement with that key into the root, which gives the next chain. */
function turn(state: State, to: Text): Chain {
  const both = derive(raw(state.root), new KeyPair(raw(state.ours)).agree(raw(to)), TURN, 64);
  state.root = text(both.subarray(0, 32));
  return { key: text(both.subarray(32)), next: 0, kept: [] };
}

function openWith(state: State, us: Identity, message: Uint8Array): Buffer {
  const usual = readUsual(message);
  const find = () => state.receiving.find(([of]) => of === usual.turn)?.[1];
  if (!find()) follow(state, usual.turn, usual.previous);
  const keys = messageKeys(take(find()!, usual.place));
  const proof = prove(keys.proof, marked(raw(state.theirs)), us.keys.public, usual.proven);
  if (!timingSafeEqual(proof, usual.proof)) throw malformed();
  const plain = cbc.open(keys.cipher, usual.sealed, keys.iv);
  // They have the session now.
  state.pending = null;
  return plain;
}

/** The other side has a new key, and so do we then. */
function follow(state: State, to: Text, previous: number): void {
  const last = state.receiving.find(([of]) => of === state.turnedTo)?.[1];
  if (last) {
    // `previous` is the number of the last one in the chain before.
    skipTo(last, previous + 1);
    last.key = null;
  }
  state.receiving.push([to, turn(state, to)]);
  state.receiving.splice(0, Math.max(0, state.receiving.length - MOST_CHAINS));
  state.previous = Math.max(0, (state.sending?.next ?? 0) - 1);
  state.ours = text(KeyPair.random().secret);
  state.turnedTo = to;
  state.sending = turn(state, to);
}

function messageKeys(seed: Text) {
  const keys = derive(ZEROS, raw(seed), MESSAGE, 96);
  return { cipher: keys.subarray(0, 32), proof: keys.subarray(32, 64), iv: keys.subarray(64, 80) };
}

/** Of who has sealed it, and for whom. */
function prove(key: Uint8Array, from: Uint8Array, to: Uint8Array, message: Uint8Array): Buffer {
  return mac(key, Buffer.concat([from, to, message])).subarray(0, PROOF);
}

function firstRoot(shared: Buffer[]): Text {
  return text(derive(ZEROS, Buffer.concat([Buffer.alloc(32, 0xff), ...shared]), FIRST));
}

/** What stands after the version. */
function inside(message: Uint8Array): Uint8Array {
  const version = message[0] ?? 0;
  if (version >> 4 !== 3 || (version & 15) > 3) throw malformed("an unknown version of an encrypted message");
  return message.subarray(1);
}

function readUsual(message: Uint8Array) {
  if (message.length <= PROOF) throw malformed();
  const proven = message.subarray(0, message.length - PROOF);
  const proof = message.subarray(message.length - PROOF);
  let turned: Buffer | undefined;
  let sealed: Buffer | undefined;
  let place = 0;
  let previous = 0;
  for (const [number, value] of fields(inside(proven))) {
    if (number === 1 && typeof value !== "bigint") turned = readPublic(value);
    else if (number === 2 && typeof value === "bigint") place = small(value);
    else if (number === 3 && typeof value === "bigint") previous = small(value);
    else if (number === 4 && typeof value !== "bigint") sealed = value;
  }
  if (!turned || !sealed) throw malformed();
  return { turn: text(turned), place, previous, sealed, proven, proof };
}

function readFirst(message: Uint8Array) {
  let registration = 0;
  let once: number | undefined;
  let signed: number | undefined;
  let base: Buffer | undefined;
  let identity: Buffer | undefined;
  let within: Buffer | undefined;
  for (const [number, value] of fields(inside(message))) {
    if (typeof value === "bigint") {
      if (number === 1) once = small(value);
      else if (number === 5) registration = small(value);
      else if (number === 6) signed = small(value);
    } else if (number === 2) base = readPublic(value);
    else if (number === 3) identity = readPublic(value);
    else if (number === 4) within = value;
  }
  if (signed === undefined || !base || !identity || !within) throw malformed();
  return { registration, once, signed, base, identity, message: within };
}

function small(number: bigint): number {
  if (number > 0xffff_ffffn) throw malformed();
  return Number(number);
}
