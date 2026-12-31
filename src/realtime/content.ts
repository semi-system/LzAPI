/** Reads what an entry of `msgs` says: see docs/protocol/media.md. */

import { looksSealed } from "../crypto/sealed.ts";
import { type Loose, firstText, idOf, isTrue, listOf, numberOf, textOf, unfold } from "../json.ts";
import type { Content, ContentKind, Mention, Quote, Style } from "../model.ts";

/** Used when a sticker does not name its type. */
export const STICKER_TYPE = 7;
/** Stands before an id that means the same person for everyone, and nothing to the rest of the service. */
export const GLOBAL = "global:";
export const EVERYONE = "-1";

const CALLS = ["misscall", "calltime", "calling", "receivecall"];

export function readContent(entry: Loose): Content {
  const { msgType, content: body } = entry;
  const words = typeof body === "string" ? body : body?.title;
  if ((numberOf(entry.isE2EE) ?? 0) !== 0 || (typeof words === "string" && looksSealed(words))) return { kind: "unsupported", why: "sealed" };
  // Such as that a reminder was removed. It comes as an ordinary message.
  if (body?.action === "msginfo.actionlist") return notice(body.title) ?? unknown();
  if (msgType === "chat.vanish") return { kind: "unsupported", why: "vanished" };
  if (msgType === "webchat" || msgType === "chat.text") {
    // With a quote or a mention the text moves into `title`.
    return typeof words === "string" ? { kind: "text", text: words, styles: body?.action === "rtf" ? readStyles(body.params) : [] } : unknown();
  }
  return readRich(String(msgType ?? ""), unfold(body) ?? {}, String(entry.dName ?? "")) ?? unknown();
}

const unknown = (): Content => ({ kind: "unsupported", why: "unknown" });

function notice(words: unknown): Content | undefined {
  const text = textOf(words);
  return text ? { kind: "notice", text } : undefined;
}

/** Only what could be opened safely counts as an address. */
function address(value: Loose): string | undefined {
  const text = textOf(value);
  return text && /^https?:\/\//i.test(text) && URL.canParse(text) ? text : undefined;
}

const firstAddress = (...values: Loose[]) => values.map(address).find((url) => url !== undefined);
const size = (...values: Loose[]) => Math.max(0, values.map((value) => numberOf(value) ?? 0).find((value) => value > 0) ?? 0);

function readRich(kind: string, content: Loose, who: string): Content | undefined {
  const params = unfold(content.params) ?? {};
  const text = (name: string) => textOf(content[name]) ?? "";
  const url = firstAddress(content.href, content.normalUrl, content.hdUrl, content.oriUrl);
  const thumb = firstAddress(content.thumb, content.thumbUrl) ?? "";
  // Films have other names for them.
  const width = size(params.width, params.video_width);
  const height = size(params.height, params.video_height);
  const durationMs = size(params.duration);
  const bytes = size(params.fileSize, params.totalSize);
  switch (kind) {
    case "chat.photo":
    case "chat.doodle": {
      const best = firstAddress(params.hd, content.hdUrl);
      if (!best && !url) return undefined;
      // The service sends the name of the file, or where it lay on a phone, instead of words.
      const isWords = (words: string) => words && !url?.endsWith(words) && !/^(content:\/\/|file:\/\/|\/storage\/)/.test(words);
      const album = idOf(params.group_layout_id);
      return {
        kind: "photo",
        url: (best ?? url)!,
        thumb: thumb || (url ?? ""),
        caption: [text("title"), text("description")].find(isWords) ?? "",
        width,
        height,
        ...(album && { album: { id: album, place: numberOf(params.id_in_group) ?? 0, count: size(params.total_item_in_group) } }),
      };
    }
    case "chat.sticker": {
      const id = size(content.id);
      return id ? { kind: "sticker", sticker: { id, category: size(content.catId), type: size(content.type) || STICKER_TYPE }, url: stickerUrl(id) } : undefined;
    }
    case "share.file":
    case "chat.file": {
      const checksum = textOf(params.checksum) ?? "";
      return url ? { kind: "file", url, name: fileName(text("title"), textOf(params.fileExt)), size: bytes, checksum: /^[0-9a-f]{32}$/i.test(checksum) ? checksum : "" } : undefined;
    }
    case "chat.voice": {
      const sound = address(params.m4a) ?? url;
      return sound ? { kind: "voice", url: sound, durationMs, size: bytes } : undefined;
    }
    case "chat.video":
    case "chat.video.msg":
      return url ? { kind: "video", url, thumb, caption: text("description"), width, height, durationMs, size: bytes } : undefined;
    case "chat.gif":
      return url ? { kind: "gif", url, thumb, width, height } : undefined;
    case "chat.link":
    case "chat.recommended":
      return readRecommended(content, params, url, thumb);
    case "chat.ecard":
      return readReminder(params) ?? notice([text("title"), text("description")].filter(Boolean).join("\n"));
    case "group.poll": {
      const question = textOf(params.question) ?? "";
      const pollId = size(params.pollId);
      if (content.action === "create") return question && pollId ? { kind: "poll", pollId, question } : undefined;
      return notice(filled(params.msg?.vi ?? params.msg?.en, [who, question]));
    }
    case "chat.webcontent":
    case "chat.webcontent.v2": {
      const page = address(params.pcItem?.data_url);
      if (content.action === "zinstant.bankcard" && page) return { kind: "bank-card", url: page };
      const written = params.customMsg ?? unfold(content.zinstant_data)?.customMsg;
      const marked = listOf(written?.highLightsV2 ?? written?.highLights).map((one) => String(one?.dpn ?? ""));
      return notice(filled(written?.msg?.vi ?? written?.msg?.en, marked));
    }
    case "chat.todo":
      return notice(params.content);
    case "chat.list.action":
      return readPost(listOf(content));
    case "chat.location.new":
    case "chat.location": {
      // The phone has shorter names for them.
      const latitude = degrees(params.latitude ?? params.lat, 90);
      const longitude = degrees(params.longitude ?? params.lo, 180);
      return latitude === undefined || longitude === undefined ? undefined : { kind: "location", latitude, longitude, name: text("description") };
    }
    default:
      return undefined;
  }
}

/** The same type carries links, contact cards, and calls that are over. */
function readRecommended(content: Loose, params: Loose, url: string | undefined, thumb: string): Content | undefined {
  const action = String(content.action ?? "").replace(/^recommened\./, "");
  const title = textOf(content.title) ?? "";
  // The second one is the card of a page.
  if (action === "user" || action === "vip") {
    const id = idOf(content.params) ?? "";
    const globalId = id.startsWith(GLOBAL) ? id.slice(GLOBAL.length) : undefined;
    return title ? { kind: "contact", name: title, ...(/^\d+$/.test(id) && { userId: id }), ...(globalId && { globalId }), url: url ?? "", thumb } : undefined;
  }
  if (CALLS.includes(action)) {
    const outgoing = params.isCaller === undefined ? action === "calling" : isTrue(params.isCaller);
    const reason = numberOf(params.reason);
    const missed = () => (reason === 3 ? "declined" : !outgoing ? "missed" : reason === 1 ? "busy" : reason === 4 || reason === 5 ? "cancelled" : "unanswered");
    return { kind: "call", outgoing, video: numberOf(params.calltype) === 1, outcome: action === "misscall" ? missed() : "took", durationMs: size(params.duration) * 1000 };
  }
  if (!url || !["", "link", "stickerset"].includes(action)) return undefined;
  return { kind: "link", url, text: title || url, title: textOf(params.mediaTitle) ?? "", description: textOf(content.description) ?? "", thumb };
}

function readReminder(params: Loose): Content | undefined {
  for (const action of listOf(params.actions)) {
    const event = unfold(action?.data);
    if (typeof event?.act !== "string" || !event.act.startsWith("create_reminder")) continue;
    const about = unfold(event.data);
    const title = textOf(unfold(about?.params)?.title);
    const startsAt = size(about?.startTime);
    if (title && startsAt) return { kind: "reminder", title, startsAt };
  }
  return undefined;
}

/** What a page writes to those who follow it: a head, and maybe more to open. */
function readPost(parts: Loose[]): Content | undefined {
  const isHead = (part: Loose) => String(part?.type ?? "").startsWith("l.a.header");
  const head = parts.find(isHead);
  if (!head) return undefined;
  const others = parts.filter((part) => !isHead(part) && textOf(part?.title)).map((part) => [textOf(part.title), address(part.href)].filter(Boolean).join(": "));
  const title = textOf(head.title) ?? "";
  const text = [textOf(head.description), ...others].filter(Boolean).join("\n");
  const url = address(head.href);
  return url ? { kind: "link", url, text: text || url, title, description: "", thumb: address(head.thumb) ?? "" } : notice(`${title}\n${text}`);
}

function degrees(value: Loose, limit: number): number | undefined {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Math.abs(number) <= limit ? number : undefined;
}

/** The service leaves places open in what it writes: `%1$s` stands for the first of `values`, and so on. */
function filled(words: Loose, values: string[]): string {
  return typeof words === "string" ? words.replace(/%(\d+)\$s/g, (_, place) => (values[Number(place) - 1] ?? "").trim()).trim() : "";
}

function fileName(name: string, extension = ""): string {
  const ending = extension.replace(/^\.+/, "");
  return !ending || name.toLowerCase().endsWith(`.${ending.toLowerCase()}`) ? name : `${name}.${ending}`;
}

export function stickerUrl(id: number): string {
  return `https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=${id}&size=130`;
}

export function readQuote(value: Loose): Quote | undefined {
  const quote = unfold(value);
  const [id, clientId] = [idOf(quote?.globalMsgId), idOf(quote?.cliMsgId)];
  // One of the two is enough, and often only the second is there.
  if (!id && !clientId) return undefined;
  return {
    id: id ?? "",
    clientId: clientId ?? "",
    senderId: idOf(quote.ownerId) ?? "",
    senderName: firstText(quote, "fromD") ?? "",
    text: typeof quote.msg === "string" ? quote.msg : "",
    kind: KIND_NUMBERS.find(([number]) => number === numberOf(quote.cliMsgType))?.[1] ?? "text",
  };
}

export function readMentions(value: Loose): Mention[] {
  return listOf(unfold(value)).flatMap((entry) => {
    const userId = idOf(entry?.uid);
    const length = size(entry?.len);
    return userId && length ? [{ ...(userId !== EVERYONE && { userId }), start: numberOf(entry.pos) ?? 0, length }] : [];
  });
}

function readStyles(value: Loose): Style[] {
  return listOf(unfold(value)?.styles).flatMap((entry) => {
    const look = textOf(entry?.st);
    const length = size(entry?.len);
    return look && length ? [{ start: numberOf(entry.start) ?? 0, length, look }] : [];
  });
}

/** Numbers that stand for kinds in quotes. The first of several is the one we send. */
const KIND_NUMBERS: [number, ContentKind][] = [
  [1, "text"],
  [31, "voice"],
  [32, "photo"],
  [37, "photo"],
  [36, "sticker"],
  [38, "link"],
  [40, "link"],
  [44, "video"],
  [46, "file"],
  [49, "gif"],
];

export const kindNumber = (kind: ContentKind) => KIND_NUMBERS.find(([, other]) => other === kind)?.[0] ?? 1;

/** The `msgType` of each kind. */
export const TYPE_NAMES: Record<ContentKind, string> = {
  text: "webchat",
  photo: "chat.photo",
  sticker: "chat.sticker",
  file: "share.file",
  voice: "chat.voice",
  video: "chat.video.msg",
  gif: "chat.gif",
  link: "chat.recommended",
  contact: "chat.recommended",
  call: "chat.recommended",
  location: "chat.location.new",
  reminder: "chat.ecard",
  notice: "chat.ecard",
  "bank-card": "chat.webcontent",
  poll: "group.poll",
  unsupported: "webchat",
};
