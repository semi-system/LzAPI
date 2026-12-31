/**
 * Older messages, which only the phone has, and the other way round: a backup that the phone restores. See
 * docs/protocol/transfer.md.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { type Core, ask } from "../core.ts";
import { ArchiveKey } from "../crypto/archive.ts";
import { BackupKey } from "../crypto/backup.ts";
import { KeyPair } from "../crypto/curve.ts";
import { bytesField, fields, numberField } from "../crypto/records.ts";
import { TransferSession, pieces } from "../crypto/transfer.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, idOf, listOf, numberOf, parseJson, textOf, unfold } from "../json.ts";
import type { Content, Message, Thread } from "../model.ts";
import { EVERYONE, kindNumber } from "../realtime/content.ts";
import { readEntries } from "../realtime/parse.ts";
import { globalIds } from "./profile.ts";

const ASK = 590;
const END = 591;
const WAKE = 592;
const ANNOUNCE = 630;
const OPEN = 631;
const RESTORE = 633;

/** Conversations in one request. */
const TOGETHER = 30;
/** Of one file, and of what comes out of a piece. More than any phone sends. */
const LARGEST = 256 << 20;
const BACKUP_PIECE = 3 << 20;

/** How long to wait for the phone, in ms. */
const PATIENCE = {
  /** Until it says anything, and until somebody has agreed. */
  answer: 120_000,
  /** Between two batches. */
  batch: 60_000,
  /** Until a phone that says nothing is asked in the way of Android as well. Others say something at once, even when they sleep. */
  silence: 6_000,
  /** While it packs an archive, after somebody has agreed. */
  packing: 600_000,
};

export interface HistoryOptions {
  /** Only what was written since then, in ms. */
  from?: number;
  /** What the phone calls this computer when it asks. */
  deviceName?: string;
  /** `asking`: somebody has to agree on the phone. `receiving`: so many of all conversations are here. */
  onStep?(step: { step: "calling" } | { step: "asking" } | { step: "receiving"; done: number; all: number }): void;
  signal?: AbortSignal;
  /** For how long to wait, in ms, where the usual times do not fit. */
  patience?: Partial<typeof PATIENCE>;
}

export interface BackupResult {
  messages: number;
  conversations: number;
  /** What is of a kind that only the service can make, or of somebody it does not know. */
  leftOut: number;
}

/** What the connection heard about a transfer. */
interface News {
  act: string;
  /** In the way of phones with Android. */
  old: boolean;
  data: Loose;
}

type Found = { chunks: Buffer[] } | { archive: Loose; key: ArchiveKey; file: Buffer };

export class History {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /**
   * Asks the phone for older messages. Somebody has to agree there. Hands them over some conversations at a time, each
   * from its oldest message on. A message that has no `id` was only ever known to the phone. Needs the connection.
   *
   * Fails with `cancelled` if somebody said no, `rejected` if the phone cannot do it now, and `no-reply` if it does not
   * answer.
   */
  async *fetch(options: HistoryOptions = {}): AsyncGenerator<Message[]> {
    if (!this.#core.link.isRunning) throw invalid("connect first: the phone answers over the connection");
    const transfer = new Transfer(this.#core, options);
    try {
      yield* transfer.run();
    } finally {
      transfer.close();
    }
  }

  /**
   * Makes a backup of messages that the phone restores, where somebody has to agree. Messages have to come one
   * conversation after the other. Everything is put together in memory first. Needs the connection.
   */
  async backup(messages: Iterable<Message> | AsyncIterable<Message>, options: { deviceName?: string; onProgress?(sent: number, size: number): void } = {}): Promise<BackupResult> {
    const { link } = this.#core;
    const opened = await link.ask(OPEN, undefined);
    const nonce = Buffer.from(textOf(opened?.server_nonce) ?? "", "base64");
    let bkid = idOf(opened?.bkid);
    if (!bkid || nonce.length === 0) throw malformed("the service gave no place for a backup");
    const salt = BackupKey.randomSalt();
    const packer = new Packer(this.#core, new BackupKey(nonce, salt));
    let some: Message[] = [];
    for await (const message of messages) {
      some.push(message);
      if (some.length >= 500) await packer.add(some.splice(0));
    }
    await packer.add(some);
    const { result } = packer;
    if (result.messages === 0) throw invalid("there is nothing that could be put into a backup");
    const file = Buffer.concat(packer.blocks);
    const announced = await link.ask(ANNOUNCE, {
      pc_device_name: options.deviceName ?? this.#core.session.profile.computerName, min_msg_ts: 0, size: file.length, original_size: packer.original,
      msg_count: result.messages, thread_count: result.conversations, crypto_version: 1, db_format_version: 1,
      checksum: createHash("sha256").update(file).digest("hex"), bkid, client_salt: salt.toString("base64"),
    });
    bkid = idOf(announced?.bkid) ?? bkid;
    const count = Math.ceil(file.length / BACKUP_PIECE);
    for (let place = 1; place <= count; place++) {
      const bytes = file.subarray((place - 1) * BACKUP_PIECE, place * BACKUP_PIECE);
      const batch = JSON.stringify({ last: place === count ? 1 : 0, chunk_id: place, total_chunk: count, size: file.length });
      await ask(this.#core, "backuppc2mb.upload", { bkid, batch_data: batch }, { name: "backup_chunk", bytes });
      options.onProgress?.(Math.min(file.length, place * BACKUP_PIECE), file.length);
    }
    await link.ask(RESTORE, undefined);
    return result;
  }
}

class Transfer {
  readonly #core: Core;
  readonly #options: HistoryOptions;
  readonly #patience: typeof PATIENCE;
  readonly #name: string;
  readonly #ours = KeyPair.random();
  readonly #news: News[] = [];
  readonly #stop: () => void;
  #wake: (() => void) | undefined;
  /** The public key, once the phone was asked for an archive. */
  #askedWith: string | undefined;
  #isDone = false;
  /** The usual ids by those of the phone. Empty for those that nobody knows. */
  readonly #ids = new Map<string, string>();

  constructor(core: Core, options: HistoryOptions) {
    this.#core = core;
    this.#options = options;
    this.#patience = { ...PATIENCE, ...options.patience };
    this.#name = options.deviceName ?? core.session.profile.computerName;
    this.#stop = core.listen(({ type, act, data }) => {
      if (type === "transfer_sync2") this.#hear({ act, old: false, data });
      else if (type === "transfer_msg" || type === "syncmsgmb") this.#hear({ act, old: true, data });
    });
  }

  #hear(news: News): void {
    this.#news.push(news);
    this.#wake?.();
  }

  close(): void {
    this.#stop();
    if (!this.#askedWith) return;
    // The service keeps the archive until it is told that nobody needs it any more, and the phone goes on showing that it is busy.
    const public_key = this.#askedWith;
    const told = this.#isDone
      ? ask(this.#core, "message.delete_snapshot_mobile_msg", { public_key })
      : ask(this.#core, "message.cancel_pull_mobile_msg", { public_key, pc_name: this.#name });
    told.catch(() => {});
  }

  async *run(): AsyncGenerator<Message[]> {
    const from = this.#options.from ?? 0;
    const limit = 0x7fff_ffff;
    const found = await this.#request(0, { type: "conversation", priority: 0, queries: [{ partition: "", from, to: Number.MAX_SAFE_INTEGER, limit }] });
    if ("archive" in found) return yield* this.#readArchive(found, from);
    const conversations = found.chunks.flatMap(readConversations);
    this.#options.onStep?.({ step: "receiving", done: 0, all: conversations.length });
    for (let place = 0; place < conversations.length; place += TOGETHER) {
      const some = conversations.slice(place, place + TOGETHER);
      const queries = some.map(({ partition, last }) => ({ partition, from, to: last, limit }));
      const found = await this.#request(place / TOGETHER + 1, { type: "message", priority: 2, queries });
      if ("archive" in found) throw malformed("the phone has changed its mind");
      const told = found.chunks.flatMap(readMessages);
      await this.#learn(told.flatMap(namedBy));
      this.#options.onStep?.({ step: "receiving", done: Math.min(conversations.length, place + TOGETHER), all: conversations.length });
      yield this.#understand(told);
    }
    this.#isDone = true;
  }

  /** One question to the phone, and everything it hands over for it, opened and unpacked. */
  async #request(number: number, req: Record<string, unknown>): Promise<Found> {
    const once = KeyPair.random();
    const syncId = randomBytes(16).toString("hex");
    const refused = this.#core.link
      .ask(ASK, {
        syncId, syncType: 0, ek: once.public.toString("base64"), ik: this.#ours.public.toString("base64"), toDevice: 0, tempKey: "",
        deviceName: this.#name, req: { ...req, batchSize: 2000 }, ver: 1, ussidx: number,
      })
      .then(() => {}, (error: ZaloError) => error.code === "rejected" && this.#hear({ act: "refused", old: false, data: error }));
    void refused;
    if (number === 0) this.#options.onStep?.({ step: "calling" });
    let batches: Loose[] | undefined;
    try {
      // Only the first question finds out what kind of phone it is.
      const answer = await this.#listen(syncId, number === 0);
      if (!Array.isArray(answer)) return answer;
      batches = answer;
    } finally {
      // The phone is always told, so that it does not wait for us.
      this.#say(END, syncId, { syncId, toDevice: 0, reason: batches ? 1 : 2 });
    }
    const files: { hasKeys: boolean; bytes: Buffer }[] = [];
    for (const batch of batches) {
      const address = textOf(batch.msgUrl);
      // What the phone could not hand over is missing.
      if (!address || (numberOf(batch.err) ?? 0) !== 0) continue;
      files.push({ hasKeys: numberOf(batch.batchType) === 2, bytes: await this.#download(address) });
    }
    // Those with keys first: they open the others.
    files.sort((a, b) => Number(b.hasKeys) - Number(a.hasKeys));
    let session: TransferSession | undefined;
    const chunks: Buffer[] = [];
    for (const { hasKeys, bytes } of files) {
      for (const piece of pieces(bytes)) {
        let packed: Buffer;
        if (hasKeys) ({ session, extra: packed } = TransferSession.open(piece, this.#ours, once));
        else if (session) packed = session.read(piece);
        else throw malformed("the phone sent no keys");
        if (packed.length > 0) chunks.push(unpack(packed));
      }
    }
    return { chunks };
  }

  #say(cmd: number, syncId: string, data: unknown): void {
    this.#core.link.send(cmd, 0, { data, reqId: `req_${cmd}_${syncId}` });
  }

  #download(address: string): Promise<Buffer> {
    return this.#core.http.downloadAll(address, LARGEST, this.#options.signal);
  }

  /** The next news, or nothing if none came until then. */
  async #next(until: number): Promise<News | undefined> {
    const { signal } = this.#options;
    if (this.#news.length === 0 && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, Math.max(0, until - Date.now()));
        signal?.addEventListener("abort", done, { once: true });
        this.#wake = done;
      });
      this.#wake = undefined;
    }
    if (signal?.aborted) throw new ZaloError("cancelled", "given up");
    return this.#news.shift();
  }

  /** Waits until the last batch is there, in the order of their numbers. */
  async #listen(syncId: string, isFirst: boolean): Promise<Loose[] | Exclude<Found, { chunks: Buffer[] }>> {
    const patience = this.#patience;
    const batches = new Map<number, Loose>();
    let last: number | undefined;
    let key: ArchiveKey | undefined;
    let mayBeOld = isFirst;
    let isWoken = false;
    const silentUntil = Date.now() + patience.silence;
    let until = Date.now() + patience.answer;
    const wake = () => {
      if (!isWoken) this.#say(WAKE, syncId, { syncId, toDevice: 0 });
      isWoken = true;
    };
    while (true) {
      const news = await this.#next(mayBeOld ? Math.min(silentUntil, until) : until);
      if (!news && !mayBeOld) throw new ZaloError("no-reply", "the phone does not answer");
      const refusal = news?.act === "refused" ? (news.data as ZaloError) : undefined;
      if (!news || refusal) {
        // Whoever says nothing is asked for an archive as well, and whatever comes first counts.
        if (!mayBeOld) throw refusal;
        mayBeOld = false;
        try {
          key = await this.#askForArchive();
          until = Date.now() + patience.answer;
          this.#options.onStep?.({ step: "asking" });
        } catch (error) {
          if (refusal) throw error;
        }
        continue;
      }
      const { act, data } = news;
      if (news.old) {
        if (!key) continue;
        const action = numberOf(data?.user_action);
        if (act === "user_confirm") {
          if (action === 0) throw new ZaloError("cancelled", "somebody said no on the phone");
          if (action !== 1 && action !== 3) throw new ZaloError("rejected", "the phone is busy");
          until = Date.now() + patience.packing;
          this.#options.onStep?.({ step: "receiving", done: 0, all: 0 });
        } else if (act === "transfer_error" && (numberOf(data?.error_code) ?? 0) !== 0) {
          throw new ZaloError("rejected", "the phone cannot do it now", { serverCode: numberOf(data.error_code)! });
        } else if (act === "syncmsg_info" && textOf(data?.url)) {
          try {
            return { archive: data, key, file: await this.#download(data.url) };
          } catch (error) {
            // The service also offers what a phone has packed long ago and nobody can fetch any more. The phone may only be asleep.
            if ((error as ZaloError).code === "cancelled") throw error;
            until = Date.now() + patience.answer;
            wake();
          }
        }
        continue;
      }
      if (data?.syncId !== syncId) continue;
      mayBeOld = false;
      if (act === "transfer_status") {
        const status = numberOf(data.status) ?? 0;
        until = Date.now() + (status === 2 || status === 3 ? patience.answer : patience.batch);
        if (status === 2) wake();
        else if (status === 3 && isFirst) this.#options.onStep?.({ step: "asking" });
        else if (status === 6 || status === 7) throw new ZaloError("cancelled", "somebody said no on the phone");
        else if (status >= 8 && status <= 10) throw new ZaloError("rejected", "the phone cannot do it now: it is busy, full, or signed out");
      } else if (act === "upload_batch" || act === "transfer_error") {
        const place = numberOf(data.idx);
        if (place === undefined) continue;
        const err = act === "transfer_error" ? (numberOf(data.errorCode) ?? numberOf(data.err) ?? -1) : data.err;
        batches.set(place, { ...data, err });
        if (data.isLast === true || data.isLast === 1) last = place;
        until = Date.now() + patience.batch;
        if (last !== undefined && batches.size > last) return [...batches].sort(([a], [b]) => a - b).map(([, batch]) => batch);
      }
    }
  }

  /** The phone shows a question then. */
  async #askForArchive(): Promise<ArchiveKey> {
    const { session } = this.#core;
    const key = session.archiveKey ? ArchiveKey.fromText(session.archiveKey) : await ArchiveKey.random();
    session.archiveKey = key.toText();
    this.#core.changed();
    const public_key = key.public;
    await ask(this.#core, "message.pull_mobile_msg", { pc_name: this.#name, public_key, from_seq_id: 0, is_retry: 0, min_seq_id: 0, temp_key: "" });
    this.#askedWith = public_key;
    return key;
  }

  async *#readArchive({ archive: about, key, file }: { archive: Loose; key: ArchiveKey; file: Buffer }, from: number): AsyncGenerator<Message[]> {
    const archive = key.open(textOf(about.encrypted_key) ?? "", textOf(about.checksum_code) ?? textOf(about.checksum) ?? "", file);
    const folder = await mkdtemp(join(tmpdir(), "lzapi-"));
    try {
      let done = 0;
      for await (const { name, bytes } of archive.unpack()) {
        // `<number>.db` for a person and `group_<number>.db` for a group.
        const [, isGroup, number] = /(?:^|\/)(group_)?(\d+)\.db$/.exec(name) ?? [];
        // One that is damaged does not spoil the others.
        const rows = number ? await readDatabase(folder, bytes, from).catch(() => []) : [];
        if (number && rows.length > 0) {
          const type = isGroup ? "group" : "user";
          await this.#learnNumbers(type, number, rows);
          yield this.#understand(rows.map((row) => toldBy(type, number, row)));
        }
        this.#options.onStep?.({ step: "receiving", done: ++done, all: archive.files.length });
      }
      this.#isDone = true;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Finds out who is meant by ids that only the phone uses. */
  async #learn(ids: string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => id && !this.#ids.has(id));
    for (let from = 0; from < unknown.length; from += 50) {
      const some = unknown.slice(from, from + 50);
      const answer = await ask(this.#core, "gid.decrypt", { globalUids: JSON.stringify(some) });
      for (const id of some) this.#ids.set(id, idOf(answer?.data?.[id]) ?? "");
    }
  }

  /** The same for the numbers of phones with Android. */
  async #learnNumbers(type: Thread["type"], number: string, rows: Row[]): Promise<void> {
    // Between two people whoever is not the other one is us.
    this.#ids.set(OURSELVES, this.#core.session.uid);
    const people = type === "user" ? [number] : rows.map((row) => row.sender);
    const unknown = [...new Set(people)].filter((one) => one !== "0" && !this.#ids.has(`user ${one}`));
    const groups = type === "group" && !this.#ids.has(`group ${number}`) ? [number] : [];
    for (let from = 0; from === 0 || from < unknown.length; from += 200) {
      const fids = unknown.slice(from, from + 200);
      const gids = from === 0 ? groups : [];
      if (fids.length + gids.length === 0) return;
      // In the same order.
      const answer = await ask(this.#core, "znoise", { fids: fids.map(Number), gids: gids.map(Number) });
      fids.forEach((one, at) => this.#ids.set(`user ${one}`, idOf(answer?.fids?.[at]) ?? ""));
      gids.forEach((one, at) => this.#ids.set(`group ${one}`, idOf(answer?.gids?.[at]) ?? ""));
    }
  }

  /** Puts the usual ids in, and reads the messages like all others. Those whose place nobody knows are left out. */
  #understand(told: Told[]): Message[] {
    const own = this.#core.session.uid;
    const lists: { msgs: Loose[]; groupMsgs: Loose[] } = { msgs: [], groupMsgs: [] };
    for (const { type, conversation, sender, entry } of told) {
      const [thread, uidFrom] = [this.#ids.get(conversation), this.#ids.get(sender)];
      if (!thread || !uidFrom) continue;
      const real = (id: Loose) => this.#ids.get(String(id)) || id;
      entry.uidFrom = uidFrom;
      entry.idTo = type === "group" || uidFrom === own ? thread : own;
      if (entry.quote?.ownerId) entry.quote.ownerId = real(entry.quote.ownerId);
      if (entry.content?.action === "recommened.user") entry.content.params = real(entry.content.params);
      for (const mention of listOf(entry.mentions)) mention.uid = real(mention.uid);
      (type === "group" ? lists.groupMsgs : lists.msgs).push(entry);
    }
    return readEntries(lists, own).flatMap((found) => {
      // What was taken back stands in its own place, and has nothing to say.
      if (found.is !== "message") return [];
      const { message } = found;
      return [{ ...message, id: message.id.startsWith("c") ? "" : message.id }];
    });
  }
}

const OURSELVES = "me";

/** A message with the ids of the phone. `entry` is like one of the service's queues, but without the ids of people. */
interface Told {
  type: Thread["type"];
  conversation: string;
  sender: string;
  entry: Loose;
}

function unpack(packed: Buffer): Buffer {
  try {
    return zstdDecompressSync(packed, { maxOutputLength: LARGEST });
  } catch (cause) {
    throw malformed("what the phone has packed is damaged", cause);
  }
}

const inner = (record: Uint8Array, place: number) => fields(record).flatMap(([at, value]) => (at === place && typeof value !== "bigint" ? [value] : []));

function readConversations(chunk: Buffer): { partition: string; last: number }[] {
  return inner(chunk, 2).flatMap((record) => {
    let [id, kind, last] = ["", 0, 0];
    for (const [place, value] of fields(record)) {
      if (place === 1 && typeof value !== "bigint") id = value.toString("utf8");
      else if (place === 2) kind = Number(value);
      else if (place === 4) last = Number(value);
    }
    const name = kind === 1 ? "oneone" : kind === 2 ? "group" : undefined;
    return name ? [{ partition: `${name}/${id}`, last }] : [];
  });
}

/** The names of numbered fields, for a record that becomes JSON. */
const ATTACHED = { 1: "type", 3: "action", 4: "params", 5: "title", 6: "href", 7: "thumb", 8: "description", 9: "catId", 10: "id", 11: "childnumber" };
const MENTIONED = { 1: "uid", 2: "pos", 3: "len", 4: "type" };
const QUOTED = { 1: "attach", 2: "ownerId", 3: "ts", 4: "fromD", 5: "cliMsgId", 6: "globalMsgId", 7: "msg", 8: "cliMsgType" };

function toJson(record: Uint8Array, names: Record<number, string>): Loose {
  const whole: Loose = {};
  for (const [place, value] of fields(record)) {
    const name = names[place];
    if (name) whole[name] = typeof value === "bigint" ? readNumber(value) : value.toString("utf8");
  }
  return whole;
}

/** Ids may be longer than a number holds. Those below 0 come as very large ones. */
function readNumber(value: bigint): number | string {
  const signed = BigInt.asIntN(64, value);
  const number = Number(signed);
  return Number.isSafeInteger(number) ? number : String(signed);
}

function readMessages(chunk: Buffer): Told[] {
  return inner(chunk, 2).flatMap((partition) => {
    const [place, conversation] = (inner(partition, 1)[0]?.toString("utf8") ?? "").split("/");
    if (!conversation || (place !== "group" && place !== "oneone")) return [];
    return inner(partition, 2).map((record): Told => ({ type: place === "group" ? "group" : "user", conversation, ...readMessage(record) }));
  });
}

function readMessage(record: Buffer): { entry: Loose; sender: string } {
  let sender = "";
  // Numbers that are 0 are left out.
  let kind = 0;
  let words: Loose = null;
  let cards: Loose[] = [];
  const entry: Loose = { dName: "" };
  for (const [place, value] of fields(record)) {
    if (typeof value === "bigint") {
      if (place === 2) entry.cliMsgId = readNumber(value);
      else if (place === 4) kind = Number(value);
      else if (place === 5) entry.ts = readNumber(value);
      else if (place === 6) entry.msgId = readNumber(value);
    } else if (place === 1) sender = value.toString("utf8");
    else if (place === 7) words = value.toString("utf8");
    else if (place === 8) {
      cards = inner(value, 1).map((card) => toJson(card, ATTACHED));
      const mentions = inner(value, 2).map((mention) => toJson(mention, MENTIONED));
      if (mentions.length > 0) entry.mentions = mentions;
      const [quote] = inner(value, 4);
      if (quote) {
        entry.quote = toJson(quote, QUOTED);
        entry.quote.cliMsgType = KINDS[numberOf(entry.quote.cliMsgType) ?? 0]?.[1] ?? 1;
      }
    }
  }
  return { entry: finish(entry, kind, words, cards), sender };
}

/** Cards of companies: several, each with a title and an address. */
const OF_AN_OFFICE = "chat.list.action";

/** The phone counts the kinds in its own way. Beside the usual name is the number that the service has for it in quotes. */
const KINDS: Record<number, [name: string, quoted: number]> = {
  0: ["webchat", 1], 2: ["chat.doodle", 37], 3: ["chat.photo", 32], 4: ["chat.photo", 32], 31: ["chat.photo", 32], 6: ["chat.voice", 31],
  10: ["chat.sticker", 36], 12: ["chat.recommended", 38], 15: [OF_AN_OFFICE, 1], 18: ["chat.location.new", 1], 19: ["chat.video.msg", 44],
  20: ["chat.ecard", 1], 21: ["chat.ecard", 1], 22: ["share.file", 46], 23: ["chat.gif", 49], 24: ["chat.webcontent", 1], 53: ["chat.webcontent", 1],
  26: ["group.poll", 1], 36: ["chat.undo", 1],
};

/** Puts what stands beside the words where the service would have it. */
function finish(entry: Loose, kind: number, words: Loose, cards: Loose[]): Loose {
  entry.msgType = KINDS[kind]?.[0] ?? `phone ${kind}`;
  const id = idOf(entry.msgId);
  if (!id || id.startsWith("-")) entry.msgId = `c${entry.cliMsgId}`;
  let card = cards[0];
  if (entry.msgType === OF_AN_OFFICE) {
    entry.msgType = /^http/.test(textOf(card?.href) ?? "") ? "chat.link" : "chat.ecard";
    card = { title: cards.map((one) => textOf(one.title) ?? "").join("\n"), href: card?.href, thumb: card?.thumb, description: card?.description };
  }
  if (entry.msgType === "chat.undo") card = { globalMsgId: entry.msgId, cliMsgId: entry.cliMsgId };
  // What stands beside a picture is in the message itself.
  if (card) entry.content = textOf(card.title) || typeof unfold(words) === "object" ? card : { ...card, title: words };
  else entry.content = entry.msgType === "chat.ecard" && typeof words === "string" ? { title: words } : words;
  return entry;
}

/** Everyone whom a message names. */
function namedBy({ conversation, sender, entry }: Told): string[] {
  const card = entry.content?.action === "recommened.user" ? [String(entry.content.params ?? "")] : [];
  const mentions = listOf(entry.mentions).map((mention) => String(mention.uid ?? "")).filter((id) => id !== EVERYONE);
  return [conversation, sender, ...card, ...(entry.quote?.ownerId ? [String(entry.quote.ownerId)] : []), ...mentions];
}

/** One message, as a phone with Android keeps it. */
interface Row {
  /** In numbers of the phone's own. */
  sender: string;
  clientId: string;
  serverId: string;
  kind: number;
  ts: number;
  text: string;
  /** Something with JSON in it. */
  more: Uint8Array | null;
}

/** Everything since `from`, the oldest first. */
async function readDatabase(folder: string, bytes: Buffer, from: number): Promise<Row[]> {
  // Says that there is a log beside it. There is none here, and it is complete without.
  if (bytes.length > 20) bytes.fill(1, 18, 20);
  const path = join(folder, "phone.db");
  await writeFile(path, bytes, { mode: 0o600 });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    // It comes from somewhere else, so nothing in it may do anything.
    db.exec("PRAGMA trusted_schema = OFF");
    const query = db.prepare(
      `SELECT CAST(coalesce(SenderId, 0) AS TEXT) AS sender, CAST(coalesce(CliMsgId, 0) AS TEXT) AS clientId,
              CAST(coalesce(GlbMsgId, 0) AS TEXT) AS serverId, CAST(coalesce(MsgType, 0) AS INTEGER) AS kind,
              CAST(coalesce(TimeStamp, 0) AS INTEGER) AS ts, CAST(coalesce(MsgContent, '') AS TEXT) AS text, CAST(BinNet AS BLOB) AS more
       FROM ChatContent WHERE TimeStamp >= ? ORDER BY TimeStamp`,
    );
    return query.all(from) as unknown as Row[];
  } finally {
    db.close();
  }
}

function toldBy(type: Thread["type"], number: string, row: Row): Told {
  const card = row.more ? cardIn(Buffer.from(row.more)) : undefined;
  const entry: Loose = { dName: "", cliMsgId: row.clientId, msgId: row.serverId, ts: row.ts };
  for (const name of ["quote", "mentions"]) if (card?.[name]) entry[name] = unfold(card[name]);
  // The one that a message as a whole is shown with may be named otherwise.
  if (card) Object.assign(card, { href: card.href ?? card.url, thumb: card.thumb ?? card.thumbUrl, description: card.description ?? card.desc });
  return {
    type,
    conversation: `${type} ${number}`,
    sender: type === "user" && row.sender !== number ? OURSELVES : `user ${row.sender}`,
    // A text with nothing but an answer or a name is still a text.
    entry: finish(entry, row.kind, row.text, card && KINDS[row.kind]?.[0] !== "webchat" ? [card] : []),
  };
}

/** The first object of JSON between bytes that nobody knows. */
function cardIn(bytes: Buffer): Loose | undefined {
  let at = -1;
  // A few are enough: the card comes early.
  for (let tries = 0; tries < 16 && (at = bytes.indexOf("{", at + 1)) >= 0; tries++) {
    const end = endOfObject(bytes, at);
    if (end === undefined) continue;
    try {
      const card = parseJson(bytes.subarray(at, end));
      if (Object.keys(card).length > 0) return card;
    } catch {
      // Then it began by chance.
    }
  }
  return undefined;
}

function endOfObject(bytes: Buffer, from: number): number | undefined {
  let [depth, isText] = [0, false];
  for (let at = from; at < bytes.length; at++) {
    const letter = bytes[at];
    if (isText) {
      if (letter === 0x5c) at++;
      else if (letter === 0x22) isText = false;
    } else if (letter === 0x22) isText = true;
    else if (letter === 0x7b) depth++;
    else if (letter === 0x7d && --depth === 0) return at + 1;
  }
  return undefined;
}

/** Puts a backup together. */
class Packer {
  readonly #core: Core;
  readonly #key: BackupKey;
  /** The ids that the phone uses. */
  readonly #ids = new Map<string, string>();
  #last = "";
  readonly blocks: Buffer[] = [];
  /** How large it was before it was packed. */
  original = 0;
  readonly result: BackupResult = { messages: 0, conversations: 0, leftOut: 0 };

  constructor(core: Core, key: BackupKey) {
    this.#core = core;
    this.#key = key;
  }

  async add(messages: Message[]): Promise<void> {
    await this.#learn(messages);
    for (let from = 0; from < messages.length; ) {
      const { thread } = messages[from]!;
      let to = from;
      while (messages[to]?.thread.id === thread.id && messages[to]?.thread.type === thread.type) to++;
      const some = messages.slice(from, to);
      from = to;
      const id = this.#ids.get(askedAs(thread));
      const records = id ? some.flatMap((message) => this.#record(message) ?? []) : [];
      this.result.leftOut += some.length - records.length;
      if (records.length === 0) continue;
      const partition = `${thread.type === "group" ? "group" : "oneone"}/${id}`;
      const inside = Buffer.concat([bytesField(1, partition), ...records.map((record) => bytesField(2, record))]);
      // How the service calls computers in a backup.
      const chunk = Buffer.concat([numberField(1, 3), bytesField(2, inside)]);
      const sealed = this.#key.seal(zstdCompressSync(chunk));
      const length = Buffer.alloc(4);
      length.writeUInt32LE(sealed.length);
      this.blocks.push(length, sealed);
      this.original += chunk.length;
      this.result.messages += records.length;
      if (this.#last !== partition) this.result.conversations++;
      this.#last = partition;
    }
  }

  async #learn(messages: Message[]): Promise<void> {
    const named = messages.flatMap(({ thread, senderId, mentions, quote, content }) => [
      askedAs(thread), senderId, ...mentions.map(({ userId }) => userId), quote?.senderId, content.kind === "contact" ? content.userId : undefined,
    ]);
    const unknown = [...new Set(named)].filter((id): id is string => Boolean(id) && !this.#ids.has(id!));
    const found = await globalIds(this.#core, unknown);
    for (const id of unknown) this.#ids.set(id, found.get(id) ?? "");
  }

  /** `undefined` for what cannot be told, or not in the name of whom. */
  #record(message: Message): Buffer | undefined {
    const sender = this.#ids.get(message.senderId);
    const about = this.#content(message.content);
    if (!sender || !about) return undefined;
    const beside: Buffer[] = about.card ? [bytesField(1, about.card)] : [];
    for (const { userId, start, length } of message.mentions) {
      const uid = userId ? this.#ids.get(userId) : EVERYONE;
      if (!uid) return undefined;
      beside.push(bytesField(2, Buffer.concat([bytesField(1, uid), number(2, start), number(3, length), number(4, userId ? 0 : 1)])));
    }
    const { quote } = message;
    const owner = quote && this.#ids.get(quote.senderId);
    // Without the one who is answered, the words alone are better than nothing.
    if (quote && owner) {
      const part = [text(2, owner), text(4, quote.senderName), number(5, quote.clientId), number(6, quote.id), text(7, quote.text), number(8, kindNumber(quote.kind))];
      beside.push(bytesField(4, Buffer.concat(part)));
    }
    return Buffer.concat([
      text(1, sender), number(2, message.clientId), number(3, message.outgoing ? 3 : 5), number(4, about.kind), number(5, message.timestamp),
      number(6, message.id), text(7, about.words ?? ""), bytesField(8, Buffer.concat(beside)),
    ]);
  }

  /** The number of the kind in a backup, the words, and the card. */
  #content(content: Content): { kind: number; words?: string; card?: Buffer } | undefined {
    const card = (kind: number, params: unknown, more: { action?: string; title?: string; url?: string; thumb?: string; about?: string }) => ({
      kind,
      card: Buffer.concat([
        text(3, more.action), text(4, typeof params === "string" ? params : JSON.stringify(params)), text(5, more.title), text(6, more.url), text(7, more.thumb), text(8, more.about),
      ]),
    });
    switch (content.kind) {
      case "text":
        return { kind: 0, words: content.text };
      case "notice":
        return { kind: 20, words: content.text };
      case "photo":
        return card(3, { width: content.width, height: content.height }, { title: content.caption, url: content.url, thumb: content.thumb });
      case "voice":
        return card(6, { m4a: content.url, duration: content.durationMs }, { url: content.url });
      case "video":
        return card(19, { width: content.width, height: content.height, duration: content.durationMs }, { url: content.url, thumb: content.thumb, about: content.caption });
      case "gif":
        return card(23, { width: content.width, height: content.height }, { url: content.url, thumb: content.thumb });
      case "file": {
        const fileExt = /\.([^.]+)$/.exec(content.name)?.[1] ?? "";
        return card(22, { fileSize: String(content.size), checksum: content.checksum, fileExt }, { title: content.name, url: content.url });
      }
      case "sticker": {
        const { id, category, type } = content.sticker;
        return { kind: 10, card: Buffer.concat([text(1, String(type)), number(9, category), number(10, id)]) };
      }
      case "location":
        return card(18, { latitude: content.latitude, longitude: content.longitude }, { about: content.name });
      case "link":
        return card(12, { mediaTitle: content.title }, { action: "recommened.link", title: content.text, url: content.url, thumb: content.thumb });
      case "contact": {
        const person = content.userId && this.#ids.get(content.userId);
        return person ? card(12, person, { action: "recommened.user", title: content.name, url: content.url, thumb: content.thumb }) : undefined;
      }
      default:
        return undefined;
    }
  }
}

/** As the service wants to be asked: groups begin with a `g`. */
const askedAs = (thread: Thread) => (thread.type === "group" ? `g${thread.id}` : thread.id);
/** Whatever is empty or 0 is left out. */
const text = (place: number, value = "") => (value ? bytesField(place, value) : Buffer.alloc(0));
const number = (place: number, value: number | string) => (/^[1-9]\d*$/.test(String(value)) ? numberField(place, BigInt(value)) : Buffer.alloc(0));
