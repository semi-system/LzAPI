import { readFile } from "node:fs/promises";
import { type Core, ask, askIn, check, named } from "../core.ts";
import { takeApart } from "../crypto/attached.ts";
import { ZaloError, invalid } from "../errors.ts";
import { type Loose, bare, idOf, listOf, numberOf, textOf, unfold } from "../json.ts";
import type { Content, ContentOf, Mention, Message, MessageRef, Sticker, Style, Thread } from "../model.ts";
import type { EndpointName } from "../net/caller.ts";
import { EVERYONE, TYPE_NAMES, kindNumber, stickerUrl } from "../realtime/content.ts";
import { REACTION_CODES, readEntries } from "../realtime/parse.ts";
import { type FileInput, type Media, type Upload, type UploadOptions, imageSize } from "./media.ts";

export interface SendOptions {
  /** It goes away by itself after so many ms, for everyone. */
  lifetimeMs?: number;
}

export interface TextOptions extends SendOptions {
  styles?: Style[];
  /** Only in groups. */
  mentions?: Mention[];
  /** Answers this message. */
  quote?: MessageRef;
}

export interface Sent {
  /** Empty if the service did not say. */
  id: string;
  clientId: string;
  thread: Thread;
}

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  site: string;
  thumb: string;
}

/** `error` is there if it was not passed on, or may not have been. */
export interface Forwarded {
  thread: Thread;
  sent?: Sent;
  error?: unknown;
}

/** A message on its way out. */
export interface Outgoing {
  thread: Thread;
  clientId: number;
  content: Content;
  /** Where the service has put what belongs to it. */
  upload?: Upload | undefined;
  mentions: Mention[];
  quote?: MessageRef | undefined;
  lifetimeMs: number;
}

/** Sends in another way, if the thread wants that. */
export type Sealer = (message: Outgoing) => Promise<Sent> | undefined;

export class Messages {
  readonly #core: Core;
  readonly #media: Media;
  /** Set by the encrypted conversations. */
  sealer: { send: Sealer; isSealed(thread: Thread): boolean } | undefined;

  constructor(core: Core, media: Media) {
    this.#core = core;
    this.#media = media;
  }

  /**
   * Sends a text. An error with the code `no-reply` means that it may have been sent, so nothing is ever sent a second
   * time by itself.
   */
  async send(thread: Thread, text: string, options: TextOptions = {}): Promise<Sent> {
    if (!text.trim()) throw invalid("there is nothing to say");
    return this.#post(thread, { kind: "text", text, styles: options.styles ?? [] }, options);
  }

  async reply(message: MessageRef, text: string, options: Omit<TextOptions, "quote"> = {}): Promise<Sent> {
    return this.send(message.thread, text, { ...options, quote: message });
  }

  /** `thumb` is a small version, which only encrypted conversations need: the service makes it otherwise. */
  async sendPhoto(thread: Thread, file: FileInput, options: SendOptions & UploadOptions & { caption?: string; thumb?: FileInput } = {}): Promise<Sent> {
    const { content, upload } = await this.#photo(thread, file, options.caption ?? "", options);
    if (options.thumb) content.thumb = upload.thumb = (await this.#media.uploadPhoto(thread, options.thumb, this.#sealing(thread, "normal"))).url;
    return this.#post(thread, content, options, upload);
  }

  /** Several pictures as one. `caption` goes as a message of its own, as the official client does it. */
  async sendAlbum(thread: Thread, files: FileInput[], options: SendOptions & { caption?: string } = {}): Promise<Sent[]> {
    if (files.length === 0) throw invalid("an album wants pictures");
    if (files.length === 1) return [await this.sendPhoto(thread, files[0]!, options)];
    const photos = [];
    for (const file of files) photos.push(await this.#photo(thread, file, "", {}));
    const id = String(this.#core.session.nextClientId());
    const sent: Sent[] = [];
    for (const [place, { content, upload }] of photos.entries()) {
      sent.push(await this.#post(thread, { ...content, album: { id, place, count: files.length } }, options, upload));
    }
    if (options.caption?.trim()) sent.push(await this.send(thread, options.caption, options));
    return sent;
  }

  async #photo(thread: Thread, file: FileInput, caption: string, options: UploadOptions) {
    const input = typeof file === "string" ? { name: file.split(/[/\\]/).at(-1)!, bytes: await readFile(file) } : file;
    const size = imageSize(input.bytes);
    if (!size) throw invalid("this is no JPEG, PNG, WebP or GIF: send it as a file");
    const upload = await this.#media.uploadPhoto(thread, input, { ...options, ...this.#sealing(thread, "HD") });
    const content: ContentOf<"photo"> = { kind: "photo", url: upload.best, thumb: upload.thumb, caption, ...size };
    return { content, upload };
  }

  #sealing(thread: Thread, eeType?: "HD" | "normal") {
    return this.sealer?.isSealed(thread) ? { seal: true, ...(eeType && { eeType }) } : {};
  }

  /** Needs the connection. */
  async sendFile(thread: Thread, file: FileInput, options: SendOptions & UploadOptions = {}): Promise<Sent> {
    const upload = await this.#media.uploadFile(thread, file, { ...options, ...this.#sealing(thread) });
    const { url, name, size, checksum } = upload;
    return this.#post(thread, { kind: "file", url, name, size, checksum }, options, upload);
  }

  /** A recording: AAC at 16 kHz with one channel, bare (ADTS). Needs the connection. */
  async sendVoice(thread: Thread, file: FileInput, durationMs: number, options: SendOptions = {}): Promise<Sent> {
    const upload = await this.#media.uploadVoice(thread, file, durationMs, this.#sealing(thread));
    return this.#post(thread, { kind: "voice", url: upload.best, durationMs, size: upload.size }, options, upload);
  }

  /** A film, with a picture that stands for it. Needs the connection. */
  async sendVideo(thread: Thread, file: FileInput, about: { thumb: FileInput; width: number; height: number; durationMs: number; caption?: string }, options: SendOptions & UploadOptions = {}): Promise<Sent> {
    const upload = await this.#media.uploadFile(thread, file, { ...options, ...this.#sealing(thread) });
    const picture = await this.#media.uploadPhoto(thread, about.thumb, this.#sealing(thread, "normal"));
    const { width, height, durationMs, caption = "" } = about;
    const content: Content = { kind: "video", url: upload.url, thumb: picture.url, caption, width, height, durationMs, size: upload.size };
    return this.#post(thread, content, options, { ...upload, thumb: picture.url });
  }

  async sendSticker(thread: Thread, sticker: Sticker, options: SendOptions = {}): Promise<Sent> {
    return this.#post(thread, { kind: "sticker", sticker, url: stickerUrl(sticker.id) }, options);
  }

  /** A moving picture that is at the service, such as one of `stickers.searchGifs`. */
  async sendGif(thread: Thread, gif: { url: string; thumb: string; width: number; height: number }, options: SendOptions = {}): Promise<Sent> {
    return this.#post(thread, { kind: "gif", ...gif }, options);
  }

  /** `text` is everything that was written, with the link in it. The page is looked at if `preview` is missing. */
  async sendLink(thread: Thread, url: string, options: SendOptions & { text?: string; preview?: LinkPreview; mentions?: Mention[] } = {}): Promise<Sent> {
    const preview = options.preview ?? (await this.previewLink(url));
    const text = options.text ?? url;
    if (!preview) return this.send(thread, text, options);
    return this.#post(thread, { kind: "link", url, text, title: preview.title, description: preview.description, thumb: preview.thumb }, options);
  }

  /** The card of a person. */
  async sendContact(thread: Thread, person: { id: string; name: string; thumb?: string }, options: SendOptions = {}): Promise<Sent> {
    const codes = await ask(this.#core, "friend.mget-qr", { fids: [person.id] });
    const url = textOf(codes?.[person.id]) ?? "";
    const upload = { ...NOWHERE, id: person.id, url };
    return this.#post(thread, { kind: "contact", name: person.name, userId: person.id, url, thumb: person.thumb ?? "" }, options, upload);
  }

  /** Sends the same content once more, without uploading it again. Sealed files and what only the service can write cannot be passed on. */
  async forward(message: Message, thread: Thread, options: SendOptions = {}): Promise<Sent> {
    const { content } = message;
    if (content.kind === "contact" && content.userId) return this.sendContact(thread, { id: content.userId, name: content.name, thumb: content.thumb }, options);
    if (content.kind === "file" && !content.checksum) throw invalid("this file came without what it takes to pass it on");
    if (content.kind === "photo") {
      const { album: _, ...alone } = content;
      return this.#post(thread, alone, options);
    }
    return this.#post(thread, content, options);
  }

  /**
   * The same for many conversations, in the order of `threads`. Plain texts go out together, other kinds one after the
   * other. One that fails does not keep the others.
   */
  async forwardToAll(message: Message, threads: Thread[], options: SendOptions = {}): Promise<Forwarded[]> {
    threads.forEach(check);
    const { content } = message;
    // The service takes nothing else for several at once.
    const text = content.kind === "text" && content.styles.length === 0 ? content.text : "";
    const together = text ? threads.filter((thread) => !this.sealer?.isSealed(thread)) : [];
    const found = new Map<Thread, Forwarded>();
    for (const type of ["user", "group"] as const) {
      const all = together.filter((thread) => thread.type === type);
      for (let from = 0; from < all.length; from += AT_ONCE) {
        for (const result of await this.#forwardTogether(all.slice(from, from + AT_ONCE), text, options.lifetimeMs ?? 0)) found.set(result.thread, result);
      }
    }
    for (const thread of threads) {
      if (!found.has(thread)) found.set(thread, await this.forward(message, thread, options).then((sent) => ({ thread, sent }), (error) => ({ thread, error })));
    }
    return threads.map((thread) => found.get(thread)!);
  }

  async #forwardTogether(threads: Thread[], text: string, ttl: number): Promise<Forwarded[]> {
    const isGroup = threads[0]!.type === "group";
    const wanted = threads.map((thread) => ({ thread, clientId: String(this.#core.session.nextClientId()) }));
    const about = { msgType: "1", msgInfo: JSON.stringify({ message: text }), totalIds: wanted.length, ttl };
    try {
      const answer = await (isGroup
        ? ask(this.#core, "group.mforward", { ...about, grids: wanted.map(({ thread, clientId }) => ({ clientId, grid: thread.id, ttl })) })
        : ask(this.#core, "message.mforward", { ...about, toIds: wanted.map(({ thread, clientId }) => ({ clientId, toUid: thread.id, ttl })) }));
      const ids = new Map(listOf(answer?.success).map((one) => [idOf(one?.clientId), idOf(one?.msgId) ?? ""]));
      return wanted.map(({ thread, clientId }) => {
        const id = ids.get(clientId);
        return id === undefined ? { thread, error: new ZaloError("rejected", "the service did not pass it on") } : { thread, sent: { id, clientId, thread } };
      });
    } catch (error) {
      // It may have arrived with some of them, so nothing is sent once more.
      return threads.map((thread) => ({ thread, error }));
    }
  }

  /** What a page says about itself. The service visits it, and learns the address. `undefined` if it says nothing. */
  async previewLink(url: string): Promise<LinkPreview | undefined> {
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return undefined;
    const data = (await ask(this.#core, "message.parselink", { link: new URL(url).href, version: 1 }))?.data;
    const title = textOf(data?.title);
    if (!title) return undefined;
    const thumb = textOf(data.thumb);
    const isOurs = thumb && URL.canParse(thumb) && this.#core.http.fetchesFrom(new URL(thumb));
    return { url, title, description: textOf(data.desc) ?? "", site: new URL(url).hostname, thumb: isOurs ? thumb : "" };
  }

  #post(thread: Thread, content: Content, options: SendOptions & { mentions?: Mention[]; quote?: MessageRef }, upload?: Upload): Promise<Sent> {
    check(thread);
    const message: Outgoing = {
      thread,
      clientId: this.#core.session.nextClientId(),
      content,
      upload,
      mentions: options.mentions ?? [],
      quote: options.quote,
      lifetimeMs: options.lifetimeMs ?? 0,
    };
    return this.sealer?.send(message) ?? this.#sendOpen(message);
  }

  async #sendOpen(message: Outgoing): Promise<Sent> {
    const { thread, clientId } = message;
    const [toUser, toGroup, params] = this.#request(message);
    const isGroup = thread.type === "group";
    // A file keeps the number that it was uploaded with.
    const number = "clientId" in params ? params.clientId : clientId;
    const answer = await askIn(this.#core, thread, toUser, toGroup, {
      ...params,
      clientId: number,
      ttl: message.lifetimeMs || (isGroup && (toGroup === "group.sendmsg" || toGroup === "group.quote") ? undefined : 0),
      ...(isGroup && VISIBLE.has(toGroup) && { visibility: 0 }),
    });
    return { id: idOf(answer?.msgId) ?? "", clientId: String(number), thread };
  }

  /** The endpoints for a person and for a group, and what goes there. */
  #request(message: Outgoing): [EndpointName, EndpointName, Record<string, unknown>] {
    const { content, clientId, mentions, quote } = message;
    const isGroup = message.thread.type === "group";
    const mentionInfo = isGroup && mentions.length > 0 ? writeMentions(mentions) : undefined;
    if ("url" in content && [content.url, "thumb" in content ? content.thumb : ""].some(takeApart)) {
      throw invalid("this file is sealed, and its key is only for the two people of an encrypted conversation");
    }
    switch (content.kind) {
      case "text": {
        const params = { message: content.text, textProperties: writeStyles(content.styles), mentionInfo };
        if (quote) return ["message.quote", "group.quote", { ...params, ...writeQuote(quote) }];
        return ["message.sms", mentionInfo ? "group.mention" : "group.sendmsg", params];
      }
      case "link": {
        const params = {
          msg: content.text, href: content.url, src: new URL(content.url).hostname, title: content.title, desc: content.description,
          thumb: content.thumb, type: 0, media: "{}", mentionInfo: mentionInfo ?? (isGroup ? "[]" : ""),
        };
        return ["message.link", "group.sendlink", params];
      }
      case "gif":
        return ["message.gif", "group.gif", { clientId: String(clientId), href: content.url, thumb: content.thumb, width: content.width, height: content.height, msg: "", type: 0 }];
      case "sticker":
        return ["message.sticker", "group.sticker", { stickerId: content.sticker.id, cateId: content.sticker.category, type: content.sticker.type }];
      case "photo": {
        const upload = message.upload ?? atTheService(clientId, content.thumb || content.url, content.url, content.thumb || content.url);
        const { album } = content;
        const params = {
          clientId: String(clientId), photoId: upload.id, width: content.width, height: content.height, rawUrl: upload.url,
          hdUrl: upload.best, thumbUrl: upload.thumb, hdSize: String(upload.size), jcp: '{"convertible":"jxl"}',
          // Words that belong to several pictures are a message of their own.
          desc: album ? "" : content.caption,
          [isGroup ? "oriUrl" : "normalUrl"]: upload.url,
          ...(album && {
            groupLayoutId: album.id, isGroupLayout: 1, idInGroup: album.place, totalItemInGroup: album.count,
            extMsgProp: JSON.stringify({ groupMediaMsg: { groupLayoutId: album.id } }),
          }),
        };
        return ["message.photo_original.send", "group.photo_original.send", params];
      }
      case "file": {
        const upload = message.upload ?? { ...atTheService(clientId, content.url), checksum: content.checksum };
        const ending = /\.([^.]+)$/.exec(content.name)?.[1]?.toLowerCase() ?? "";
        const params = {
          clientId: upload.clientId, fileId: upload.id, checksum: upload.checksum, checksumSha: "", extention: ending, fileExt: ending,
          totalSize: content.size, fileSize: String(content.size), fileName: content.name, fType: 1, fileCount: 0, fdata: "{}", fileUrl: upload.url,
        };
        return ["message.asyncfile.msg", "group.asyncfile.msg", params];
      }
      case "voice": {
        const upload = message.upload ?? atTheService(clientId, content.url);
        return this.#passOn(clientId, 3, { voiceUrl: upload.url, m4aUrl: upload.best, fileSize: content.size, duration: content.durationMs });
      }
      case "video": {
        const upload = message.upload ?? atTheService(clientId, content.url, content.url, content.thumb);
        const { durationMs, width, height, size, caption } = content;
        const properties = { color: -1, size: -1, type: 1003, subType: 0, ext: { sSrcType: -1, sSrcStr: "", msg_warning_type: 0 } };
        return this.#passOn(clientId, 5, { videoUrl: upload.url, thumbUrl: upload.thumb, duration: durationMs, width, height, fileSize: size, title: caption, properties });
      }
      case "contact":
        if (!message.upload) break;
        return this.#passOn(clientId, 6, { contactUid: message.upload.id, qrCodeUrl: message.upload.url });
    }
    throw invalid(`a ${content.kind} cannot be sent like this`);
  }

  #passOn(clientId: number, msgType: number, info: unknown): [EndpointName, EndpointName, Record<string, unknown>] {
    return ["message.forward", "group.forward", { clientId: String(clientId), msgType, msgInfo: JSON.stringify(info) }];
  }

  /** Takes a message of ours back for everyone. */
  async recall(message: MessageRef): Promise<void> {
    named(message);
    const params = { msgId: message.id, cliMsgIdUndo: message.clientId };
    if (this.#isSealed(message)) await ask(this.#core, "e2ee.pc.message.undo", { ...params, toid: message.thread.id, destType: 3 });
    else if (message.thread.type === "group") await ask(this.#core, "group.undomsg", { ...params, grid: message.thread.id, visibility: 0 });
    else await ask(this.#core, "message.undo", { ...params, toid: message.thread.id });
  }

  #isSealed(message: MessageRef): boolean {
    return message.encrypted ?? this.sealer?.isSealed(message.thread) ?? false;
  }

  /** Takes back several messages of one conversation. Says for each whether it is gone. */
  async recallAll(messages: MessageRef[]): Promise<boolean[]> {
    const [first] = messages;
    if (!first) return [];
    messages.forEach(named);
    if (messages.some(({ thread }) => thread.id !== first.thread.id || thread.type !== first.thread.type)) throw invalid("these are of several conversations");
    const numbers = messages.map(() => this.#core.session.nextClientId());
    const msgs = messages.map((message, at) => ({ cliMsgId: numbers[at], cliMsgIdUndo: message.clientId, globalMsgId: message.id }));
    const answer = this.#isSealed(first)
      ? await ask(this.#core, "e2ee.pc.message.multi_undo", { toid: first.thread.id, destType: 3, msgs })
      : await askIn(this.#core, first.thread, "message.multi_undo", "group.multi_undomsg", { msgs });
    // Those that were taken back have the number of the notice behind our own.
    return numbers.map((number) => (answer?.data?.[number] ?? null) !== null);
  }

  /** Removes messages from all of our own devices. Others keep them. */
  async delete(messages: MessageRef[]): Promise<void> {
    const [first] = messages;
    if (!first) return;
    messages.forEach(named);
    if (messages.some(({ thread }) => thread.id !== first.thread.id || thread.type !== first.thread.type)) throw invalid("these are of several conversations");
    const msgs = messages.map((message) => ({ cliMsgId: message.clientId, globalMsgId: message.id, ownerId: message.senderId, destId: message.thread.id }));
    if (this.#isSealed(first)) {
      await ask(this.#core, "e2ee.pc.message.delete", { toid: first.thread.id, cliMsgId: this.#core.session.nextClientId(), msgs, onlyMe: 1, destType: 3 });
      return;
    }
    await askIn(this.#core, first.thread, "message.delete", "group.deletemsg", { cliMsgId: this.#core.session.nextClientId(), msgs, onlyMe: 1 });
  }

  /** Reacts to a message with one of `REACTIONS`. With an empty icon it takes back all of our reactions to it. */
  async react(message: MessageRef, icon: string): Promise<void> {
    named(message);
    const code = icon ? REACTION_CODES.find(([name]) => name.trimEnd() === icon.trimEnd()) : (["", -1] as const);
    if (!code) throw invalid(`the service has no reaction ${icon}`);
    const words = JSON.stringify({ rMsg: [{ gMsgID: bare(message.id), cMsgID: bare(message.clientId), msgType: 1 }], rIcon: code[0], rType: code[1], source: 6 });
    await askIn(this.#core, message.thread, "message.reaction", "group.reaction", { react_list: [{ message: words, clientId: this.#core.session.nextClientId() }] });
  }

  /** Tells that we have seen the reactions to these messages of ours. Never sent by itself. */
  async markReactionsSeen(thread: Thread, messageIds: string[]): Promise<void> {
    check(thread);
    if (messageIds.length === 0) return;
    const isGroup = thread.type === "group";
    await ask(this.#core, isGroup ? "group.react_seen" : "message.react_seen", { seenInfos: [{ [isGroup ? "groupId" : "uid"]: thread.id, msgIds: messageIds }] });
  }

  /** Tells the others that we have seen everything up to this message of theirs. Never sent by itself. */
  async markSeen(message: Message): Promise<void> {
    await this.#receipt(message, "message.seenv2", "group.seenv2", { st: 0, at: 0, cmd: 0 }, {});
  }

  /** Tells the others that this message has arrived. Never sent by itself. */
  async markDelivered(message: Message): Promise<void> {
    await this.#receipt(message, "message.deliveredv2", "group.deliveredv2", { st: -1, at: -1, cmd: -1 }, { seen: 0 });
  }

  async #receipt(message: Message, toUser: EndpointName, toGroup: EndpointName, usual: { st: number; at: number; cmd: number }, more: Record<string, unknown>): Promise<void> {
    check(message.thread);
    const { thread, content } = message;
    const isGroup = thread.type === "group";
    const raw = message.raw as Loose;
    const one = {
      cmi: message.clientId || message.id, gmi: message.id, si: message.senderId, di: isGroup ? thread.id : "0",
      mt: textOf(raw?.msgType) ?? TYPE_NAMES[content.kind],
      st: numberOf(raw?.st) ?? usual.st, at: numberOf(raw?.at) ?? usual.at, cmd: numberOf(raw?.cmd) ?? usual.cmd, ts: message.timestamp,
    };
    if (toUser === "message.seenv2") Object.assign(one, usual);
    const infos = { ...more, data: [one], ...(isGroup ? { grid: thread.id } : toUser === "message.seenv2" && { senderId: thread.id }) };
    await ask(this.#core, isGroup ? toGroup : toUser, { msgInfos: JSON.stringify(infos) });
  }

  /** Tells the others that we are typing. At most every 4 seconds; nothing is sent in between. */
  async typing(thread: Thread): Promise<void> {
    const key = `${thread.type}/${thread.id}`;
    const now = Date.now();
    if (now - (this.#typed.get(key) ?? 0) < 4000) return;
    this.#typed.set(key, now);
    await askIn(this.#core, thread, "message.typing", "group.typing", thread.type === "user" ? { destType: 3 } : {});
  }

  readonly #typed = new Map<string, number>();

  /** The latest message of every conversation, as far as the service still has it. Older ones only come from the phone: see `history`. */
  async latest(): Promise<Message[]> {
    const data = await ask(this.#core, "preloadconvers.get-last-msgs", { threadIdLocalMsgId: "{}" });
    return readEntries(data, this.#core.session.uid).flatMap((entry) => (entry.is === "message" ? [entry.message] : []));
  }

  /** Up to where messages were received and seen, as far as the service says it. For groups it has never known anything, so there the list is empty. */
  async status(thread: Thread, messageIds: string[] = []): Promise<{ id: string; delivered: number; seen: number }[]> {
    check(thread);
    const name = thread.type === "group" ? "group.getStatusMsg" : "message.getStatusMsg";
    const param = JSON.stringify({ data: [{ ...(thread.type === "group" && { ids: messageIds }), tId: thread.id }] });
    const answer = unfold((await ask(this.#core, name, { param }))?.data);
    const infos = answer?.data?.statusInfos ?? [];
    return infos.flatMap((info: Loose) => (info.ids ?? []).flatMap((one: Loose) => {
      const id = idOf(one.id) ?? "";
      // Stands for a message of which it knows nothing.
      return id === "-1" ? [] : [{ id, delivered: Math.max(0, numberOf(one.deliver) ?? 0), seen: Math.max(0, numberOf(one.seen) ?? 0) }];
    }));
  }

  /** Has the service translate a text into `vi`, `en`, `ko`, `zh-hans` or `zh-hant`. */
  async translate(thread: Thread, text: string, into: "vi" | "en" | "ko" | "zh-hans" | "zh-hant"): Promise<string> {
    check(thread);
    // It insists on two languages, and does not mind if the first one is wrong.
    const guess = /[\uac00-\ud7a3]/.test(text) ? "ko" : /[\u4e00-\u9fff]/.test(text) ? "zh-hans" : /[\u1ea0-\u1ef9ăđơư]/i.test(text) ? "vi" : "en";
    const srcLang = guess !== into ? guess : into === "en" ? "vi" : "en";
    const answer = await ask(this.#core, "aifeatures.translate.v1.manual", {
      reqId: `pcw_${this.#core.session.nextClientId()}`, threadId: thread.id, type: thread.type === "group" ? 1 : 0, srcLang, desLang: into, msg: { text },
    });
    const translated = textOf(answer?.text);
    if (!translated) throw new ZaloError("rejected", "the service gave no translation");
    return translated;
  }
}

/** To so many conversations with one request. */
const AT_ONCE = 20;

/** These endpoints for groups want it. */
const VISIBLE = new Set<EndpointName>(["group.sendmsg", "group.quote", "group.mention", "group.gif", "group.forward"]);

const NOWHERE: Upload = { id: "", clientId: "", url: "", best: "", thumb: "", checksum: "", size: 0, name: "" };

/** What somebody else has uploaded, or we have before, does not have to be uploaded again. Any new number will do as its id. */
export function atTheService(clientId: number, url: string, best = url, thumb = url): Upload {
  return { ...NOWHERE, id: String(clientId), clientId: String(clientId), url, best, thumb };
}

export function writeStyles(styles: Style[]): string | undefined {
  if (styles.length === 0) return undefined;
  return JSON.stringify({ styles: styles.map(({ start, length, look }) => ({ start, len: length, st: look })), ver: 0 });
}

function writeMentions(mentions: Mention[]): string {
  return JSON.stringify(mentions.map(({ userId, start, length }) => ({ pos: start, uid: userId ?? EVERYONE, len: length, type: userId ? 0 : 1 })));
}

/** The words of a message, as others see them when it is answered. */
export function wordsOf(content: Content | undefined): string {
  if (!content) return "";
  if ("text" in content) return content.text;
  if ("caption" in content) return content.caption;
  if ("name" in content) return content.name;
  return "title" in content ? content.title : "question" in content ? content.question : "";
}

function writeQuote(quote: MessageRef): Record<string, unknown> {
  return {
    qmsgOwner: quote.senderId, qmsgId: quote.id, qmsgCliId: quote.clientId, qmsgType: kindNumber(quote.content?.kind ?? "text"),
    qmsgTs: quote.timestamp ?? 0, qmsg: wordsOf(quote.content), qmsgAttach: smallPicture(quote),
  };
}

/** Lets the others show a small picture of what is answered. */
export function smallPicture({ content }: MessageRef): string | undefined {
  if (!content || content.kind === "text" || !("url" in content)) return undefined;
  if (content.kind === "sticker") return JSON.stringify({ id: content.sticker.id, catId: content.sticker.category, type: content.sticker.type });
  const has = content as { width?: number; height?: number; size?: number; thumb?: string };
  const params = JSON.stringify({ width: has.width ?? 0, height: has.height ?? 0, fileSize: has.size ?? 0 });
  return JSON.stringify({ title: wordsOf(content), description: "", href: content.url, thumb: has.thumb ?? "", params });
}
