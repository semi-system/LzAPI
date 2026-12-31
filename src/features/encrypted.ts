/**
 * Conversations that only the devices of two people can read. Every message is sealed once for each device: those of the
 * other person, and our own others.
 *
 * Every step of a session is stored before anybody sees what came of it, so that no key is ever used twice and nothing
 * that was opened gets lost.
 */

import { createHash, randomInt } from "node:crypto";
import { type Core, ask } from "../core.ts";
import { putTogether, takeApart } from "../crypto/attached.ts";
import { KeyPair } from "../crypto/curve.ts";
import { unwrapSealed, wrapSealed } from "../crypto/sealed.ts";
import { type Bundle, type Identity, type PreKeys, RatchetSession, signPreKey } from "../crypto/signal.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, bare, idOf, listOf, numberOf, textOf, unfold } from "../json.ts";
import type { Message, Thread } from "../model.ts";
import type { EndpointName } from "../net/caller.ts";
import { GLOBAL, kindNumber, readContent, readQuote } from "../realtime/content.ts";
import type { SecretStore } from "../store.ts";
import { type Outgoing, type Sent, atTheService, smallPicture, wordsOf, writeStyles } from "./messages.ts";
import { globalIds } from "./profile.ts";

/** How the service numbers the devices of a person. */
const PHONE = 0;
const COMPUTER = 2;

const SUBMIT_KEYS = 540;
const ASK_KEYS = 541;
const MORE_KEYS = 542;
const BEGIN = 543;
const ACKNOWLEDGE = 544;
const PROCESSED = 545;

/** One-time keys at the service, and when there have to be more. */
const ONCE = 20;
const FEW = 8;
/** Of registrations, as Signal has it. */
const LARGEST = 0x3fff;
/** A device that joins so soon after the first one belongs to the beginning. */
const TOGETHER_MS = 10 * 60 * 1000;
/** Texts that can be opened again for a while, in case they come once more. */
const MOST_OPENED = 200;

interface OurKeys {
  secret: string;
  registration: number;
  signed: number;
  /** The service has them. */
  known: boolean;
  keys: { id: number; once: boolean; secret: string }[];
}

/** What is kept about one person. */
interface Kept {
  /** By the number of the device. */
  sessions: Record<string, string>;
  /** What each device is known by. */
  identities: Record<string, string>;
  since: number;
  /** That is not what it was, and nobody has said yet that it is fine. */
  doubted: boolean;
  /** Names of texts and what was in them. */
  opened: [name: string, plain: string][];
}

interface ForDevice {
  person: string;
  device: number;
  registration: number;
  /** Each word sealed by itself. An empty one stays empty. */
  texts: string[];
}

/** Something of a message that is sealed by itself. */
interface Word {
  name: string;
  plain: Uint8Array | string;
  /** The address that the sealed key goes behind. */
  address?: string;
}

interface Parcel {
  endpoint: EndpointName;
  words: Word[];
  /** What everybody may see. */
  open: Record<string, unknown>;
  /** The number of its kind, if it is one that is passed on. Then everything else goes inside. */
  passedOn?: number;
}

export class Encrypted {
  readonly #core: Core;
  #store: SecretStore | undefined;
  #people = new Set<string>();
  #last: Promise<unknown> = Promise.resolve();

  constructor(core: Core) {
    this.#core = core;
  }

  /**
   * Has to be called before anything else here, and before `connect`, with a place of its own for each account. From
   * then on sealed messages of known sessions are opened, and what is sent to those people is sealed.
   */
  async use(store: SecretStore): Promise<void> {
    this.#store = store;
    this.#people = new Set(JSON.parse((await store.get("people")) ?? "[]") as string[]);
  }

  #open(): SecretStore {
    if (!this.#store) throw invalid("call encrypted.use with a store first");
    return this.#store;
  }

  /** Whether what we write there is sealed. */
  isWith(thread: Thread): boolean {
    return thread.type === "user" && this.#people.has(thread.id);
  }

  /** Only one step at a time. Never held while waiting for the service, whose answer comes on the way that events come on. */
  #step<T>(what: () => Promise<T>): Promise<T> {
    const done = this.#last.then(what);
    this.#last = done.catch(() => {});
    return done;
  }

  async #ours(): Promise<OurKeys | undefined> {
    const kept = await this.#open().get("identity");
    return kept ? (JSON.parse(kept) as OurKeys) : undefined;
  }

  #keepOurs(ours: OurKeys): Promise<void> {
    return this.#open().set("identity", JSON.stringify(ours));
  }

  async #person(id: string): Promise<Kept> {
    const kept = await this.#open().get(`person ${id}`);
    return kept ? (JSON.parse(kept) as Kept) : { sessions: {}, identities: {}, since: 0, doubted: false, opened: [] };
  }

  async #keepPerson(id: string, kept: Kept): Promise<void> {
    await this.#open().set(`person ${id}`, JSON.stringify(kept));
    // A session with another device of ours does not make our own notes sealed.
    if (this.#people.has(id) || Object.keys(kept.sessions).length === 0) return;
    this.#people.add(id);
    await this.#open().set("people", JSON.stringify([...this.#people]));
  }

  /**
   * Gives the service keys of this device, if it has none. **From then on whoever writes to us in secret seals for this
   * device as well**, so its store must not get lost. Needs the connection.
   */
  async becomeKnown(): Promise<void> {
    const given = await this.#step(async () => {
      if ((await this.#ours())?.known) return undefined;
      const registration = randomInt(1, LARGEST + 1);
      const us: Identity = { keys: KeyPair.random(), registration };
      const signed = { id: registration + 1, keys: KeyPair.random() };
      const once = freshKeys(registration + 2);
      const kept = [{ ...signed, once: false }, ...once.map((key) => ({ ...key, once: true }))];
      await this.#keepOurs({
        secret: us.keys.secret.toString("base64"), registration, signed: signed.id, known: false,
        keys: kept.map(({ id, once, keys }) => ({ id, once, secret: keys.secret.toString("base64") })),
      });
      return {
        delSS: 1,
        key: {
          deviceId: COMPUTER,
          preKey: { iKey: writeKey(registration, us.keys), signature: signPreKey(us, signed.keys).toString("base64"), spKey: writeKey(signed.id, signed.keys) },
          opKeys: once.map(({ id, keys }) => writeKey(id, keys)),
        },
      };
    });
    if (!given) return;
    await this.#core.link.ask(SUBMIT_KEYS, given);
    await this.#step(async () => {
      const ours = await this.#ours();
      if (ours) await this.#keepOurs({ ...ours, known: true });
    });
  }

  /**
   * Begins an encrypted conversation, with all devices of the other person and our own others. Fails with `rejected` if
   * that person has none that can do it. Needs the connection.
   */
  async begin(personId: string): Promise<void> {
    await this.becomeKnown();
    const own = this.#core.session.uid;
    for (const whom of new Set([personId, own])) {
      const isOwn = whom === own;
      const question = { uids: [{ uid: whom, deviceId: -1 }], isReInit: 0, msgInfoNoti: 1, isAutoUpgrade: 0 };
      let bundles: [number, Bundle][] = [];
      try {
        bundles = readBundles((await this.#core.link.ask(ASK_KEYS, question))?.data?.[whom]);
      } catch (error) {
        // Having no other device is no obstacle.
        if (!isOwn || !(error instanceof ZaloError) || error.code !== "rejected") throw error;
      }
      if (isOwn) bundles = bundles.filter(([device]) => device !== COMPUTER);
      if (bundles.length === 0) {
        if (isOwn) continue;
        throw new ZaloError("rejected", "this person has no device that can read encrypted messages");
      }
      const data = await this.#step(async () => {
        const us = identityOf(await this.#ours());
        const hello = await this.#hello();
        const kept = await this.#person(whom);
        const data = bundles.map(([device, bundle]) => {
          const session = RatchetSession.begin(us, bundle);
          const known = kept.sessions[device];
          if (known) session.after(RatchetSession.fromJSON(known));
          const sealed = wrapSealed(session.seal(us, hello));
          kept.sessions[device] = session.toJSON();
          meet(kept, device, session.identity);
          return { deviceId: device, data: sealed };
        });
        await this.#keepPerson(whom, kept);
        return data;
      });
      await this.#core.link.ask(BEGIN, { type: 1, uidTo: whom, data });
    }
  }

  /** Told in the first words of a session: which other devices we have. */
  async #hello(): Promise<Buffer> {
    const others = Object.keys((await this.#person(this.#core.session.uid)).sessions).map(Number);
    return Buffer.from(JSON.stringify({ subDevice: others }));
  }

  /** From now on, what we send there is no longer sealed. What still comes sealed can be opened no more. */
  async end(personId: string): Promise<void> {
    await this.#step(async () => {
      await this.#open().delete(`person ${personId}`);
      this.#people.delete(personId);
      await this.#open().set("people", JSON.stringify([...this.#people]));
    });
  }

  /** Whether the keys of a person are not what they were. Compare the {@link safetyCode} then. */
  async isDoubted(personId: string): Promise<boolean> {
    return (await this.#person(personId)).doubted;
  }

  /** It is fine that these keys are others now. */
  async trust(personId: string): Promise<void> {
    await this.#step(async () => this.#keepPerson(personId, { ...(await this.#person(personId)), doubted: false }));
  }

  /** Sixty digits for the keys of both sides. If the other person sees the same ones, nobody is between the two. */
  async safetyCode(personId: string): Promise<string> {
    const own = this.#core.session.uid;
    const sides = [];
    for (const whom of [own, personId]) {
      const keys = new Set(Object.values((await this.#person(whom)).sessions).map((session) => RatchetSession.fromJSON(session).identity.toString("hex")));
      if (whom === own) keys.add(identityOf(await this.#ours()).keys.public.toString("hex"));
      if (keys.size === 0) throw invalid("there is no encrypted conversation with this person");
      sides.push(digitsOf([...keys].sort()));
    }
    return sides.sort().join("");
  }

  /** Seals words for every device that is to read them. */
  #seal(personId: string, words: Word[]): Promise<{ registration: number; sealed: ForDevice[] }> {
    return this.#step(async () => {
      const us = identityOf(await this.#ours());
      const sealed: ForDevice[] = [];
      // In our own notes both are the same.
      for (const whom of new Set([personId, this.#core.session.uid])) {
        const kept = await this.#person(whom);
        for (const [device, state] of Object.entries(kept.sessions)) {
          const session = RatchetSession.fromJSON(state);
          const texts = words.map(({ plain }) => (plain.length === 0 ? "" : wrapSealed(session.seal(us, Buffer.from(plain as Uint8Array)))));
          kept.sessions[device] = session.toJSON();
          sealed.push({ person: whom, device: Number(device), registration: session.registration, texts });
        }
        if (Object.keys(kept.sessions).length > 0) await this.#keepPerson(whom, kept);
      }
      if (!sealed.some(({ person }) => person === personId)) throw invalid("there is no encrypted conversation with this person");
      return { registration: us.registration, sealed };
    });
  }

  /** Opens what one device has sealed for this one. */
  #openText(personId: string, device: number, text: string): Promise<Buffer> {
    return this.#step(async () => {
      const name = createHash("sha256").update(text).digest("base64");
      const kept = await this.#person(personId);
      const before = kept.opened.find(([known]) => known === name);
      if (before) return Buffer.from(before[1], "base64");
      const sealed = unwrapSealed(text);
      if (!sealed) throw malformed("not a sealed text");
      const ours = await this.#ours();
      const us = identityOf(ours);
      const state = kept.sessions[device];
      let session = state ? RatchetSession.fromJSON(state) : undefined;
      let plain: Buffer;
      let used: number | undefined;
      if (sealed.kind === "first") {
        ({ session, plain, used } = RatchetSession.answer(session, us, keysOf(ours!), sealed.bytes));
        meet(kept, device, session.identity);
      } else {
        if (!session) throw malformed("sealed for a session that is not known here");
        plain = session.open(us, sealed.bytes);
      }
      kept.sessions[device] = session.toJSON();
      kept.opened = [...kept.opened, [name, plain.toString("base64")] as [string, string]].slice(-MOST_OPENED);
      await this.#keepPerson(personId, kept);
      if (used !== undefined) await this.#refill(ours!, used);
      return plain;
    });
  }

  /** Nobody can begin a good session without a one-time key. */
  async #refill(ours: OurKeys, used: number): Promise<void> {
    const keys = ours.keys.filter((key) => !(key.once && key.id === used));
    if (keys.filter((key) => key.once).length >= FEW) return this.#keepOurs({ ...ours, keys });
    // Numbers of keys that are gone may still be in a message on its way.
    const last = Math.max(ours.signed + ONCE, ...ours.keys.map((key) => key.id));
    const fresh = freshKeys(last + 1);
    await this.#keepOurs({ ...ours, keys: [...keys, ...fresh.map(({ id, keys }) => ({ id, once: true, secret: keys.secret.toString("base64") }))] });
    // Nobody can wait for an answer here: it would come on the same way.
    this.#core.link.tell(MORE_KEYS, { deviceId: COMPUTER, id: ours.registration, opKeys: fresh.map(({ id, keys }) => writeKey(id, keys)) });
  }

  /** Whether a frame was about sessions. Nothing here waits for the service. */
  async hear(cmd: number, data: Loose): Promise<boolean> {
    if (![BEGIN, ACKNOWLEDGE, PROCESSED].includes(cmd)) return false;
    if (!this.#store) return true;
    for (const one of listOf(data?.eesession)) {
      const person = idOf(one?.uidFrom);
      const device = numberOf(one?.deviceId);
      if (!person || device === undefined) continue;
      const text = typeof one.data === "string" ? one.data : "";
      if (cmd === ACKNOWLEDGE) {
        if (text) await this.#openText(person, device, text).catch(() => {});
      } else if (cmd === BEGIN) {
        const back = await this.#answer(person, device, text).catch(() => undefined);
        const registration = (await this.#ours())?.registration ?? 0;
        const about = { deviceId: device, ts: numberOf(one.ts) ?? 0, ...(back ? { data: back } : { iid: registration }) };
        this.#core.link.tell(ACKNOWLEDGE, { type: back ? 1 : 0, uidTo: person, data: [about] });
      }
      // The service does not have to tell us of it again.
      this.#core.link.tell(PROCESSED, { queueName: "", info: [{ gid: idOf(one.msgId) ?? "", cmd, subCmd: 0, sid: person, deviceId: device }] });
    }
    return true;
  }

  /** Somebody wants to write to us in secret. */
  async #answer(person: string, device: number, text: string): Promise<string> {
    await this.#openText(person, device, text);
    return this.#step(async () => {
      const us = identityOf(await this.#ours());
      const kept = await this.#person(person);
      const session = RatchetSession.fromJSON(kept.sessions[device]!);
      const sealed = wrapSealed(session.seal(us, await this.#hello()));
      kept.sessions[device] = session.toJSON();
      await this.#keepPerson(person, kept);
      return sealed;
    });
  }

  /** Opens a message in place. What cannot be opened stays as it is. */
  async openMessage(message: Message): Promise<void> {
    if (!this.#store || message.thread.type !== "user") return;
    const found = readSealed(message.raw);
    if (!found) return;
    const person = found.from ?? this.#core.session.uid;
    const plain: (Buffer | undefined)[] = [];
    for (const { text } of found.places) plain.push(await this.#openText(person, found.device, text).catch(() => undefined));
    // Only the first is needed.
    if (!plain[0]) return;
    const entry = withPlain(found, plain);
    message.content = readContent(entry);
    message.encrypted = true;
    const quote = readQuote(entry.quote);
    if (quote) message.quote = quote;
    else delete message.quote;
  }

  async send(message: Outgoing): Promise<Sent> {
    const { thread, clientId } = message;
    const parcel = await this.#pack(message);
    const { registration, sealed } = await this.#seal(thread.id, parcel.words);
    const list = sealed.map((one) => {
      const inside: Record<string, unknown> = { ...parcel.open };
      parcel.words.forEach((word, at) => {
        const text = one.texts[at]!;
        if (text) inside[word.name] = word.address ? putTogether(word.address, text) : text;
      });
      return {
        toId: one.person, platform: one.device, clientId, imei: this.#core.session.device.id,
        e2eeExt: JSON.stringify({ version: 0, compat_version: 0, sender_iid: registration, iid: one.registration }),
        ...(parcel.passedOn === undefined ? inside : { msgType: parcel.passedOn, msgInfo: JSON.stringify(inside) }),
      };
    });
    const answer = await ask(this.#core, parcel.endpoint, {
      listParams: JSON.stringify(list), destType: 3, threadId: thread.id, clientId, ...(parcel.passedOn !== undefined && { msgType: parcel.passedOn }),
    });
    return { id: idOf(answer?.msgId) ?? idOf(answer?.minGlobalMsgId) ?? "", clientId: String(clientId), thread };
  }

  async #globalId(id: string): Promise<string> {
    const global = (await globalIds(this.#core, [id])).get(id);
    if (!global) throw malformed("the service did not say what this person is called everywhere");
    return global;
  }

  async #pack(message: Outgoing): Promise<Parcel> {
    const { content, quote, clientId } = message;
    if (message.lifetimeMs > 0) throw invalid("messages that go away by themselves cannot be sealed");
    switch (content.kind) {
      case "text": {
        const words = [word("message", content.text), word("textProperties", writeStyles(content.styles) ?? "")];
        if (!quote) return { endpoint: "e2ee.pc.message.sms", words, open: {} };
        const kind = quote.content?.kind ?? "text";
        words.push(
          word("qmsg", wordsOf(quote.content)), word("qmsgOwnerDName", quote.senderName ?? ""), word("qmsgOwner", await this.#globalId(quote.senderId)),
          word("qmsgAttach", smallPicture(quote) ?? ""),
        );
        const open = { qmsgId: quote.id || "1", qmsgCliId: quote.clientId, qmsgType: kindNumber(kind), qmsgTs: quote.timestamp ?? 0 };
        return { endpoint: "e2ee.pc.message.quote", words, open };
      }
      case "sticker": {
        const { id, category, type } = content.sticker;
        return { endpoint: "e2ee.pc.message.sticker", words: [word("stickerId", fourBytes(id)), word("cateId", fourBytes(category)), word("type", fourBytes(type))], open: {} };
      }
      case "gif": {
        const size = { width: content.width, height: content.height };
        const words = [word("href", content.url), word("prmE2EE", JSON.stringify(size)), word("thumb", content.thumb)];
        return { endpoint: "e2ee.pc.message.gif", words, open: { msg: "", type: 0, action: "recommend.gif", ...size } };
      }
      case "link": {
        const src = new URL(content.url).hostname;
        const words = [word("msg", content.text), word("href", content.url), word("src", src), word("title", content.title), word("thumb", content.thumb), word("prmE2EE", JSON.stringify({ mediaTitle: content.title, src }))];
        return { endpoint: "e2ee.pc.message.link", words, open: { type: 0, mentionInfo: "" } };
      }
      case "contact": {
        const id = message.upload?.id ?? content.userId;
        if (!id) throw invalid("this card names nobody");
        const about = JSON.stringify({ gUid: await this.#globalId(id), qrCodeUrl: content.url });
        return { endpoint: "e2ee.pc.message.forward", passedOn: 6, words: [word("title", content.name), word("thumb", content.thumb), word("desc", about), word("href", content.url)], open: { action: "recommened.user" } };
      }
      case "photo": {
        const upload = message.upload ?? atTheService(clientId, content.thumb || content.url, content.url);
        const { album } = content;
        const size = { width: content.width, height: content.height };
        const inside = {
          ...size, hd: upload.best, hdUrl: upload.best, rawUrl: upload.url,
          ...(album && { is_group_layout: 1, group_layout_id: album.id, id_in_group: album.place, total_item_in_group: album.count }),
        };
        const open = {
          photoId: bare(upload.id), hdSize: String(upload.size), zsource: -1, ttl: 0, ...size,
          ...(album && {
            isGroupLayout: 1, groupLayoutId: album.id, idInGroup: album.place, totalItemInGroup: album.count,
            extMsgProp: JSON.stringify({ groupMediaMsg: { groupLayoutId: album.id } }),
          }),
        };
        const words = [
          word("desc", album ? "" : content.caption), word("prmE2EE", JSON.stringify(inside)),
          key("thumbUrl", upload.thumb), key("normalUrl", upload.url), key("hdUrl", upload.best), key("rawUrl", upload.url),
        ];
        return { endpoint: "e2ee.pc.message.photo", words, open };
      }
      case "file": {
        const upload = message.upload ?? { ...atTheService(clientId, content.url), checksum: content.checksum };
        const fileExt = /\.([^.]+)$/.exec(content.name)?.[1]?.toLowerCase() ?? "";
        const inside = { fileSize: content.size, checksum: upload.checksum, checksumSha: "", fileExt, fdata: "{}", fType: 1 };
        const words = [key("fileUrl", upload.url), word("prmE2EE", JSON.stringify(inside)), word("fileName", content.name)];
        return { endpoint: "e2ee.pc.message.file", words, open: { fileId: upload.id, zsource: -1, ttl: 0 } };
      }
      case "video": {
        const upload = message.upload ?? atTheService(clientId, content.url, content.url, content.thumb);
        const inside = { video_width: content.width, video_height: content.height, duration: content.durationMs, fileSize: content.size, video_rotation: 0 };
        const words = [word("title", content.caption), key("videoUrl", upload.url), key("thumbUrl", upload.thumb), word("prmE2EE", JSON.stringify(inside))];
        return { endpoint: "e2ee.pc.message.forward", passedOn: 5, words, open: {} };
      }
      case "voice": {
        const upload = message.upload ?? atTheService(clientId, content.url);
        const inside = { m4a: upload.best, duration: content.durationMs, fileSize: content.size };
        return { endpoint: "e2ee.pc.message.forward", passedOn: 3, words: [key("voiceUrl", upload.url), word("prmE2EE", JSON.stringify(inside))], open: {} };
      }
      default:
        throw invalid(`a ${content.kind} cannot be sent in an encrypted conversation`);
    }
  }
}

const word = (name: string, plain: Uint8Array | string): Word => ({ name, plain });

/** Refuses a file that is not sealed: everybody could read it. */
function key(name: string, address: string): Word {
  const sealed = takeApart(address);
  if (!sealed) throw invalid("this file is not sealed: send it anew instead of passing it on");
  return { name, plain: sealed.key, address: sealed.address };
}

function fourBytes(number: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(number);
  return bytes;
}

const freshKeys = (from: number) => Array.from({ length: ONCE }, (_, n) => ({ id: from + n, keys: KeyPair.random() }));
const writeKey = (id: number, keys: KeyPair) => ({ id, key: keys.public.toString("base64") });

function identityOf(ours: OurKeys | undefined): Identity {
  if (!ours) throw invalid("this device has no keys: call encrypted.becomeKnown first");
  return { keys: new KeyPair(Buffer.from(ours.secret, "base64")), registration: ours.registration };
}

function keysOf(ours: OurKeys): PreKeys {
  const find = (id: number, once: boolean) => {
    const key = ours.keys.find((key) => key.id === id && key.once === once);
    return key && new KeyPair(Buffer.from(key.secret, "base64"));
  };
  return { signed: (id) => find(id, false), once: (id) => find(id, true) };
}

/** Remembers what a device is known by, and doubts if that is new. */
function meet(kept: Kept, device: number, identity: Buffer): void {
  const now = Date.now();
  const text = identity.toString("base64");
  const before = kept.identities[device];
  if (before === text) return;
  kept.identities[device] = text;
  kept.since ||= now;
  kept.doubted ||= before !== undefined || now - kept.since > TOGETHER_MS;
}

/** As with Signal, making it takes long enough that nobody finds other keys with the same digits. */
function digitsOf(keys: string[]): string {
  const all = Buffer.from(keys.join(""), "hex");
  let sum: Buffer = all;
  for (let round = 0; round < 5200; round++) sum = createHash("sha512").update(sum).update(all).digest();
  return Array.from({ length: 6 }, (_, n) => String(sum.readUIntBE(n * 5, 5) % 100_000).padStart(5, "0")).join("");
}

/** A device whose keys make no sense is left out. */
function readBundles(devices: Loose): [number, Bundle][] {
  return listOf(devices).flatMap((device): [number, Bundle][] => {
    const { iKey, spKey, signature } = device?.preKey ?? {};
    const once = listOf(device?.opKeys)[0];
    const bytes = (value: Loose) => Buffer.from(textOf(value) ?? "", "base64");
    const [number, registration, signed] = [device?.deviceId, iKey?.id, spKey?.id].map(numberOf);
    if (number === undefined || registration === undefined || signed === undefined) return [];
    const bundle: Bundle = { registration, identity: bytes(iKey.key), signed: { id: signed, key: bytes(spKey.key) }, signature: bytes(signature) };
    const onceId = numberOf(once?.id);
    if (onceId !== undefined) bundle.once = { id: onceId, key: bytes(once.key) };
    return [[number, bundle]];
  });
}

/** How something sealed stands in its place: all of it, only the key behind an address, or a number of four bytes. */
type How = "whole" | "key" | "number";

/** What is sealed of each kind of message, the most important first. */
const PLACES: Record<string, [path: string, how: How][]> = {
  // The text is inside if parts of it look different.
  webchat: [["content", "whole"], ["content.title", "whole"], ["content.params", "whole"], ["quote.msg", "whole"], ["quote.fromD", "whole"], ["quote.attach", "whole"]],
  "chat.photo": [["content.href", "key"], ["content.params", "whole"], ["content.thumb", "key"], ["content.title", "whole"], ["content.description", "whole"]],
  "share.file": [["content.href", "key"], ["content.params", "whole"], ["content.title", "whole"], ["content.thumb", "key"]],
  "chat.video.msg": [["content.href", "key"], ["content.params", "whole"], ["content.thumb", "key"], ["content.title", "whole"]],
  "chat.voice": [["content.href", "key"], ["content.params", "whole"]],
  "chat.doodle": [["content.href", "key"], ["content.params", "whole"]],
  "chat.gif": [["content.href", "whole"], ["content.params", "whole"], ["content.title", "whole"], ["content.thumb", "whole"]],
  "chat.sticker": [["content.id", "number"], ["content.catId", "number"], ["content.type", "number"]],
  "chat.location.new": [["content.params", "whole"], ["content.description", "whole"], ["content.title", "whole"]],
  "chat.recommended": [["content.title", "whole"], ["content.thumb", "whole"], ["content.href", "whole"], ["content.description", "whole"]],
};
const LINK_PLACES: [string, How][] = [["content.href", "whole"], ["content.params", "whole"], ["content.title", "whole"], ["content.thumb", "whole"], ["content.description", "whole"]];

interface SealedEntry {
  /** Missing for ourselves. */
  from: string | undefined;
  device: number;
  places: { path: string; how: How; text: string }[];
  entry: Loose;
}

const read = (entry: Loose, path: string): Loose => path.split(".").reduce((at, name) => (typeof at === "object" && at !== null ? at[name] : undefined), entry);

function write(entry: Loose, path: string, value: unknown): void {
  const names = path.split(".");
  const last = names.pop()!;
  names.reduce((at, name) => at[name], entry)[last] = value;
}

/** `undefined` if it is of a kind that cannot be opened. */
function readSealed(raw: Loose): SealedEntry | undefined {
  const entry = structuredClone(raw);
  // Whoever writes in a form that we cannot know yet says so.
  if ((numberOf(unfold(entry?.e2eeExt)?.compat_version) ?? 0) > 0) return undefined;
  entry.content = unfold(entry.content);
  entry.quote = unfold(entry.quote);
  const isLink = entry.msgType === "chat.recommended" && entry.content?.action === "recommened.link";
  const places = isLink ? LINK_PLACES : PLACES[entry.msgType];
  if (!places) return undefined;
  const found = places.flatMap(([path, how]) => {
    const text = read(entry, path);
    if (typeof text !== "string" || !text) return [];
    const apart = how === "key" ? takeApart(text) : undefined;
    // The address itself is sealed if it does not look like one.
    if (!apart && text.startsWith("http")) return [];
    const sealed = (apart?.key ?? text).replace(/%2b/gi, "+").replace(/%2f/gi, "/").replace(/%3d/gi, "=");
    return [{ path, how: apart || how !== "key" ? how : ("whole" as const), text: sealed }];
  });
  if (!found[0]?.path.startsWith(places[0]![0])) return undefined;
  return { from: idOf(entry.uidFrom), device: numberOf(entry.paramsExt?.platformType) ?? PHONE, places: found, entry };
}

/** The message as if it had come in the open. */
function withPlain({ entry, places }: SealedEntry, plain: (Buffer | undefined)[]): Loose {
  places.forEach(({ path, how }, at) => {
    const bytes = plain[at];
    let value: unknown = null;
    if (bytes && how === "whole") value = bytes.toString("utf8");
    else if (bytes && how === "number" && bytes.length === 4) value = bytes.readUInt32LE();
    else if (bytes && how === "key") value = putTogether(takeApart(read(entry, path))!.address, bytes.toString("utf8"));
    write(entry, path, value);
  });
  if (!textOf(entry.quote?.msg) && !textOf(entry.quote?.attach)) entry.quote = null;
  const { content } = entry;
  if (entry.msgType === "chat.video.msg" && !content.description) content.description = content.title;
  if (entry.msgType === "chat.recommended" && !["recommened.link", "recommened.vip", "recommened.stickerset"].includes(content.action)) {
    const who = idOf(unfold(content.description)?.gUid);
    content.action = "recommened.user";
    content.params = who ? `${GLOBAL}${who}` : null;
  }
  entry.isE2EE = 0;
  return entry;
}
