import { createHash } from "node:crypto";
import { type FileHandle, open } from "node:fs/promises";
import { basename } from "node:path";
import { type Core, ask, askIn, check, hearing } from "../core.ts";
import { openFile, sealFile, takeApart } from "../crypto/attached.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, firstText, idOf, isTrue, listOf, numberOf, textOf } from "../json.ts";
import type { Control, Message, Thread } from "../model.ts";

const PIECE = 2 << 20;
/** What the service takes at most. */
export const LARGEST_FILE = 2 ** 30;
const TRIES = 3;
const READY_MS = 30_000;
/** The number of a picture when a new address is asked for. */
const PICTURE = 2;

/** The path of a file, or its bytes with a name. */
export type FileInput = string | { name: string; bytes: Uint8Array };

/** Where the service has put something. */
export interface Upload {
  id: string;
  /** The number under which it was uploaded. */
  clientId: string;
  /** Pictures: in the usual size. */
  url: string;
  /** Pictures: the sharp version. Recordings: AAC. */
  best: string;
  thumb: string;
  /** MD5. */
  checksum: string;
  size: number;
  name: string;
}

export interface UploadOptions {
  /** Hears how many bytes have arrived. */
  onProgress?(sent: number, size: number): void;
}

/** `media` are pictures and films. */
export type SharedKind = "media" | "file" | "link";

/** Something that was sent to a group, as the service keeps it. */
export interface Shared {
  id: string;
  kind: SharedKind;
  url: string;
  thumb: string;
  /** The name of a file, or the title of a page. */
  name: string;
  size: number;
  /** MD5, or empty. */
  checksum: string;
  width: number;
  height: number;
  senderId: string;
  senderName: string;
  messageId: string;
  clientId: string;
  timestamp: number;
}

/** Sealed for an encrypted conversation. */
type Sealing = { seal?: boolean; eeType?: "HD" | "normal" };

interface Source {
  name: string;
  size: number;
  piece(from: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export class Media {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** The service keeps it for this conversation, and nobody hears of it yet. */
  async uploadPhoto(thread: Thread, file: FileInput, options: UploadOptions & Sealing = {}): Promise<Upload> {
    const { answer, name, size, key, clientId } = await this.#upload(thread, "message.photo_original.upload", "group.photo_original.upload", file, options);
    const id = idOf(answer?.photoId);
    const url = textOf(answer?.normalUrl);
    if (!id || !url) throw malformed("the service did not say where the picture is");
    const sealed = (address: Loose) => (textOf(address) ? withKey(address, key) : "");
    return { id, clientId, url: withKey(url, key), best: sealed(answer.hdUrl) || withKey(url, key), thumb: sealed(answer.thumbUrl) || withKey(url, key), checksum: "", size, name };
  }

  /** Needs the connection, because the address comes there. */
  async uploadFile(thread: Thread, file: FileInput, options: UploadOptions & Sealing = {}): Promise<Upload> {
    let done: { answer: Loose; name: string; size: number; checksum: string; key: string; clientId: string } | undefined;
    let id = "";
    const ready = await hearing(this.#core, readReady("file_done"), READY_MS, async () => {
      done = await this.#upload(thread, "message.asyncfile.upload", "group.asyncfile.upload", file, options);
      id = idOf(done.answer?.fileId) ?? "";
      if (!id) throw malformed("the service did not say what the file is called");
      return (ready) => ready.fileId === id;
    });
    const { name, size, checksum, key } = done!;
    const url = withKey(ready.url, key);
    return { id, clientId: idOf(done!.answer.clientFileId) ?? done!.clientId, url, best: url, thumb: "", checksum, size, name };
  }

  /** A recording: AAC at 16 kHz with one channel, bare (ADTS). Needs the connection. */
  async uploadVoice(thread: Thread, file: FileInput, durationMs: number, options: Sealing = {}): Promise<Upload> {
    const source = await openSource(file);
    const { bytes, key } = await whole(source, options.seal);
    const clientId = String(this.#core.session.nextClientId());
    const name = `voice-${clientId}.aac`;
    let id = "";
    const ready = await hearing(this.#core, readReady("voice_aac_success"), READY_MS, async () => {
      const params = {
        clientId, fileName: name, fileSize: bytes.length, totalSize: bytes.length, totalChunk: 1, chunkId: 1,
        duration: Math.ceil(durationMs / 1000), fileType: "aac", isE2EE: options.seal ? 1 : 0,
      };
      const answer = await this.#piece(thread, "message.voice.upload", "group.voice.upload", params, name, bytes);
      id = idOf(answer?.fileId) ?? "";
      if (!id) throw malformed("the service did not say what the recording is called");
      return (ready) => ready.fileId === id;
    });
    return { id, clientId, url: withKey(ready.url, key), best: withKey(ready.best || ready.url, key), thumb: "", checksum: "", size: bytes.length, name };
  }

  async #upload(thread: Thread, toUser: "message.photo_original.upload" | "message.asyncfile.upload", toGroup: "group.photo_original.upload" | "group.asyncfile.upload", file: FileInput, options: UploadOptions & Sealing) {
    let source = await openSource(file);
    try {
      const clientId = this.#core.session.nextClientId();
      const { name, size } = source;
      let [key, plainSum, sentName] = ["", "", name];
      if (options.seal) {
        const sealed = await whole(source, true);
        ({ key, plainSum } = sealed);
        // Its name says a lot. Whoever gets it finds the right one among what is sealed.
        sentName = `${clientId}.${/\.([^.]+)$/.exec(name)?.[1] ?? "bin"}`;
        source = await openSource({ name: sentName, bytes: sealed.bytes });
      }
      const totalChunk = Math.ceil(size / PIECE);
      const hash = createHash("md5");
      let answer: Loose;
      for (let chunkId = 1; chunkId <= totalChunk; chunkId++) {
        const bytes = await source.piece((chunkId - 1) * PIECE);
        hash.update(bytes);
        const params = {
          totalChunk, fileName: sentName, clientId, totalSize: size, isE2EE: options.seal ? 1 : 0, jxl: 0, chunkId,
          ...(options.eeType && { eeType: options.eeType }),
        };
        answer = await this.#piece(thread, toUser, toGroup, params, sentName, bytes);
        options.onProgress?.(Math.min(size, chunkId * PIECE), size);
      }
      return { answer, name, size, checksum: plainSum || hash.digest("hex"), key, clientId: String(clientId) };
    } finally {
      await source.close();
    }
  }

  async #piece(thread: Thread, toUser: Parameters<typeof askIn>[2], toGroup: Parameters<typeof askIn>[3], params: Record<string, unknown>, name: string, bytes: Uint8Array): Promise<Loose> {
    for (let tries = 1; ; tries++) {
      try {
        return await askIn(this.#core, thread, toUser, toGroup, params, { name, bytes });
      } catch (error) {
        // The number of the piece makes repeating it harmless.
        const isLost = error instanceof ZaloError && (error.code === "offline" || error.code === "no-reply");
        if (!isLost || tries >= TRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, 400 * tries));
      }
    }
  }

  /**
   * What was sent to a group, the latest first, also before this device was signed in. `next` leads to what is older, and
   * is missing at the end. The service does not always know every picture.
   */
  async sharedIn(groupId: string, kind: SharedKind, options: { from?: string; limit?: number } = {}): Promise<{ items: Shared[]; next?: string }> {
    check({ type: "group", id: groupId });
    const data = await ask(this.#core, "mediastore.list", { media_type: kind, group_id: groupId, limit: options.limit ?? 50, ...(options.from && { last_id: options.from }) });
    const items = listOf(data?.items).flatMap((entry) => readShared(entry, kind) ?? []);
    const next = idOf(data?.last_id);
    return { items, ...(isTrue(data?.has_more) && next && next !== options.from && { next }) };
  }

  /** Takes something out of that list. The message stays. Not tried. */
  async removeShared(groupId: string, item: Pick<Shared, "id" | "kind">): Promise<void> {
    check({ type: "group", id: groupId });
    await ask(this.#core, "mediastore.remove", { media_type: item.kind, media_id: item.id, group_id: groupId });
  }

  /** New addresses for a picture whose old ones have run out. The service does this for pictures only. Needs the connection. */
  async renewPicture(message: Pick<Message, "thread" | "content">): Promise<{ url: string; thumb: string; expiresAt: number }> {
    const { thread, content } = message;
    check(thread);
    if (content.kind !== "photo" || takeApart(content.url)) throw invalid("only pictures that are not sealed get a new address");
    const old = content.url;
    const info = { hdUrl: old, thumbUrl: content.thumb || old, oriUrl: old, normalUrl: old, isE2EE: 0, isOriginal: 0 };
    const find = ({ type, act, data }: Control) => (type === "photo" && act === "renew_link" ? listOf(data).find((one) => idOf(one?.destId) === thread.id) : undefined);
    // The news do not say which picture they are about, so there is one question at a time.
    const answer = this.#renewing.then(() =>
      hearing(this.#core, find, READY_MS, async () => {
        await ask(this.#core, "message.renewlink", { toId: thread.id, msgType: PICTURE, msgInfo: JSON.stringify(info), isGroup: thread.type === "group" ? 1 : 0 });
      }),
    );
    this.#renewing = answer.catch(() => {});
    const found = await answer;
    const url = firstText(found, "hd", "normal", "img");
    if ((numberOf(found.errorCode) ?? 0) !== 0 || !url) throw new ZaloError("rejected", "the service no longer has this picture", { serverCode: numberOf(found.errorCode) ?? 0 });
    return { url, thumb: textOf(found.thumb) ?? url, expiresAt: numberOf(found.expiredTime) ?? 0 };
  }

  #renewing: Promise<unknown> = Promise.resolve();

  /** Fetches the picture, file, recording or film of a message, and opens it if it is sealed. */
  async download(address: string, options: { largest?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
    const sealed = takeApart(address);
    const bytes = await this.#core.http.downloadAll(sealed?.address ?? address, options.largest ?? LARGEST_FILE, options.signal);
    return sealed ? openFile(bytes, sealed.key) : bytes;
  }

  /**
   * The same piece by piece, for large files. `from` is a place inside of the file. Sealed files cannot be fetched like
   * this: use {@link download}.
   */
  async stream(address: string, options: { from?: number; signal?: AbortSignal } = {}): Promise<{ size: number | undefined; chunks: AsyncGenerator<Buffer> }> {
    if (takeApart(address)) throw invalid("a sealed file has to be fetched as a whole");
    return this.#core.http.download(address, options);
  }

  /** Asks the service to write down a voice message. Needs the connection. `undefined` if it could not. */
  async voiceToText(url: string): Promise<string | undefined> {
    const find = ({ type, act, data }: Control) => (type === "voice2text" && act === "convert_finish" ? data : undefined);
    const heard = await hearing(this.#core, find, 60_000, async () => {
      const answer = await ask(this.#core, "aifeatures.voice2text", { url });
      return (data: Loose) => data?.req_id === answer?.req_id;
    });
    return heard.err === 0 ? String(heard.text ?? "").trim() : undefined;
  }
}

interface Ready {
  fileId: string;
  url: string;
  best: string;
}

/** See "Uploading" in docs/protocol/media.md. */
function readReady(kind: "file_done" | "voice_aac_success") {
  return ({ type, data, raw }: Control): Ready | undefined => {
    if (type !== kind) return undefined;
    const fileId = idOf(raw.fileId) ?? idOf(data?.fileId);
    // The names of recordings are numbers for the forms: AMR and AAC.
    const best = kind === "voice_aac_success" ? firstText(data, "6", "5") : "";
    const url = kind === "voice_aac_success" ? firstText(data, "5", "6") : firstText(data, "url", "fileUrl");
    return fileId && url ? { fileId, url, best: best ?? "" } : undefined;
  };
}

const withKey = (address: string, key: string) => (key ? `${address}?e2esession=${key}` : address);

async function whole(source: Source, seal = false): Promise<{ bytes: Uint8Array; key: string; plainSum: string }> {
  const parts: Uint8Array[] = [];
  for (let from = 0; from < source.size; from += PIECE) parts.push(await source.piece(from));
  await source.close();
  const bytes = Buffer.concat(parts);
  const plainSum = createHash("md5").update(bytes).digest("hex");
  return { ...(seal ? sealFile(bytes) : { bytes, key: "" }), plainSum };
}

async function openSource(file: FileInput): Promise<Source> {
  let handle: FileHandle | undefined;
  try {
    if (typeof file !== "string") {
      const { bytes } = file;
      return sized({ name: safeName(file.name), size: bytes.length, piece: async (from) => bytes.subarray(from, from + PIECE), close: async () => {} });
    }
    handle = await open(file);
    const opened = handle;
    const { size } = await opened.stat();
    const piece = async (from: number) => {
      const bytes = Buffer.alloc(Math.min(PIECE, size - from));
      let filled = 0;
      while (filled < bytes.length) {
        const { bytesRead } = await opened.read(bytes, filled, bytes.length - filled, from + filled);
        if (bytesRead === 0) throw invalid("the file was changed in the meantime");
        filled += bytesRead;
      }
      return bytes;
    };
    return sized({ name: safeName(basename(file)), size, piece, close: () => opened.close().catch(() => {}) });
  } catch (error) {
    await handle?.close();
    throw error;
  }
}

function sized(source: Source): Source {
  if (source.size === 0) throw invalid("the file is empty");
  if (source.size > LARGEST_FILE) throw new ZaloError("too-large", "the service takes 1 GB at most");
  return source;
}

const safeName = (name: string) => name.replace(/[\u0000-\u001f/\\]/g, "_").trim() || "file";

/** Of a JPEG, PNG, GIF or WebP. `undefined` if it is none of them. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const says = (text: string, at: number) => data.toString("latin1", at, at + text.length) === text;
  try {
    if (says("\x89PNG", 0)) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    if (says("GIF8", 0)) return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
    if (says("RIFF", 0) && says("WEBP", 8)) {
      if (says("VP8X", 12)) return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
      if (says("VP8L", 12)) {
        const both = data.readUInt32LE(21);
        return { width: (both & 0x3fff) + 1, height: ((both >>> 14) & 0x3fff) + 1 };
      }
      if (says("VP8 ", 12)) return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
      return undefined;
    }
    if (data[0] !== 0xff || data[1] !== 0xd8) return undefined;
    let turned = false;
    for (let at = 2; ; ) {
      if (data[at] !== 0xff) return undefined;
      const kind = data[at + 1]!;
      if (kind === 0xff) {
        at++;
        continue;
      }
      // Cameras write how the picture has to be turned.
      if (kind === 0xe1 && says("Exif", at + 4)) turned ||= isTurned(data.subarray(at + 10, at + 2 + data.readUInt16BE(at + 2)));
      const isSize = kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind);
      if (isSize) {
        const [height, width] = [data.readUInt16BE(at + 5), data.readUInt16BE(at + 7)];
        return turned ? { width: height, height: width } : { width, height };
      }
      at += 2 + data.readUInt16BE(at + 2);
    }
  } catch {
    return undefined;
  }
}

function isTurned(exif: Buffer): boolean {
  const little = exif.toString("latin1", 0, 2) === "II";
  const two = (at: number) => (little ? exif.readUInt16LE(at) : exif.readUInt16BE(at));
  const start = little ? exif.readUInt32LE(4) : exif.readUInt32BE(4);
  for (let n = 0; n < two(start); n++) {
    const at = start + 2 + n * 12;
    if (two(at) === 0x0112) return two(at + 8) >= 5;
  }
  return false;
}

function readShared(entry: Loose, kind: SharedKind): Shared | undefined {
  const id = idOf(entry?.id);
  const url = textOf(entry?.src_url);
  if (!id || !url) return undefined;
  return {
    id, kind, url, thumb: textOf(entry.thumb_url) ?? "", name: firstText(entry, "file_name", "title") ?? "", size: numberOf(entry.file_size) ?? 0,
    checksum: textOf(entry.checksum) ?? "", width: numberOf(entry.tWidth) ?? 0, height: numberOf(entry.tHeight) ?? 0,
    senderId: idOf(entry.owner_id) ?? "", senderName: textOf(entry.owner_name) ?? "", messageId: idOf(entry.global_msg_id) ?? "",
    clientId: idOf(entry.client_msg_id) ?? "", timestamp: numberOf(entry.created_time) ?? 0,
  };
}
