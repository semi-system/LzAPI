import { type Core, ask } from "../core.ts";
import { inflate, isGzip } from "../crypto/frame.ts";
import { ZaloError, malformed } from "../errors.ts";
import { type Loose, isTrue, listOf, numberOf, parseJson, textOf } from "../json.ts";
import type { Sticker } from "../model.ts";
import { STICKER_TYPE } from "../realtime/content.ts";

const LARGEST_CATALOG = 8 << 20;

export interface StickerPack {
  id: number;
  name: string;
  icon: string;
}

export interface Gif {
  url: string;
  /** Stands still. */
  thumb: string;
  width: number;
  height: number;
}

export interface GifTopic {
  name: string;
  icon: string;
  keywords: string[];
}

/** Stickers and moving pictures that the service offers. */
export class Stickers {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** Every pack there is, those of the account first. */
  async packs(): Promise<StickerPack[]> {
    const [list, own] = await Promise.all([ask(this.#core, "message.sticker.category.list.v2"), ask(this.#core, "message.sticker.personalized.list").catch(() => undefined)]);
    const url = textOf(list?.dataUrl);
    if (!url) throw malformed("the service did not say where the packs are");
    const bytes = await this.#core.http.downloadAll(url, LARGEST_CATALOG);
    const packs = new Map<number, StickerPack>();
    for (const entry of listOf(parseJson(isGzip(bytes) ? inflate(bytes, LARGEST_CATALOG * 4) : bytes))) {
      const id = numberOf(entry?.id);
      if (id && !packs.has(id)) packs.set(id, { id, name: textOf(entry.name) ?? "", icon: textOf(entry.iconUrl) ?? "" });
    }
    const first = listOf(own?.sticker_cates).map((entry) => numberOf(entry) ?? numberOf(entry?.cate_id));
    const place = (pack: StickerPack) => (first.includes(pack.id) ? first.indexOf(pack.id) : first.length);
    return [...packs.values()].sort((a, b) => place(a) - place(b));
  }

  async ofPack(pack: number): Promise<Sticker[]> {
    const list = await ask(this.#core, "message.sticker.category.sticker_detail", { cid: String(pack) });
    return read(Array.isArray(list) ? list : list?.stickers, "id", "cateId");
  }

  async search(keyword: string): Promise<Sticker[]> {
    return read(await ask(this.#core, "message.sticker.search", { keyword }), "sticker_id", "cate_id");
  }

  /** The words, in small letters, that the service has a few fitting stickers for. */
  async words(): Promise<string[]> {
    const answer = await ask(this.#core, "message.sticker.suggest.keywords");
    return listOf(answer?.keywords).flatMap((word) => textOf(word)?.toLowerCase() ?? []);
  }

  /** Those that fit one of {@link words}. */
  async forWord(keyword: string): Promise<Sticker[]> {
    return read((await ask(this.#core, "message.sticker.suggest.stickers", { keyword, gif: 0, guggy: 0 }))?.sugg_sticker, "sticker_id", "cate_id");
  }

  /** One sticker by its id. */
  async get(id: number): Promise<Sticker | undefined> {
    return read([await ask(this.#core, "message.sticker.sticker_detail", { sid: id })], "id", "cateId")[0];
  }

  /** Which packs the account has, on all of its devices, in this order. */
  async setOwn(packs: number[]): Promise<void> {
    const own = await ask(this.#core, "message.sticker.personalized.list");
    const answer = await ask(this.#core, "message.sticker.personalized.update", { version: numberOf(own?.version) ?? 0, sticker_cates: packs });
    const error = numberOf(answer?.error) ?? 0;
    if (error !== 0) throw new ZaloError("rejected", "the service did not take the packs", { serverCode: error });
  }

  /** The packs of the account. */
  async own(): Promise<number[]> {
    const own = await ask(this.#core, "message.sticker.personalized.list");
    return listOf(own?.sticker_cates).flatMap((entry) => numberOf(entry) ?? numberOf(entry?.cate_id) ?? []);
  }

  /** Words under which moving pictures are offered, for {@link searchGifs}. */
  async gifTopics(): Promise<GifTopic[]> {
    const data = await ask(this.#core, "message.giphy.cates", { offset: 0, limit: 50 });
    return listOf(data?.data_list).flatMap((entry) => {
      const name = textOf(entry?.name);
      const keywords = listOf(entry?.keywords).flatMap((word) => textOf(word)?.trim() || []);
      return name ? [{ name, icon: textOf(entry.icon) ?? "", keywords }] : [];
    });
  }

  /** Moving pictures for these words, or the popular ones if there are none, after the first `from`. */
  async searchGifs(keyword = "", from = 0): Promise<{ gifs: Gif[]; hasMore: boolean }> {
    const page = { offset: from, limit: 20 };
    const data = keyword.trim() ? await ask(this.#core, "message.giphy.search", { ...page, keyword: keyword.trim() }) : await ask(this.#core, "message.giphy.trending", page);
    const gifs = listOf(data?.data_list).flatMap((entry) => {
      const size = [entry?.normal, entry?.original, entry?.hd].find((size) => textOf(size?.url));
      return size ? [{ url: size.url, thumb: textOf(entry.preview?.url) ?? "", width: numberOf(size.width) ?? 0, height: numberOf(size.height) ?? 0 }] : [];
    });
    return { gifs, hasMore: isTrue(data?.has_more) };
  }
}

function read(list: Loose, id: string, category: string): Sticker[] {
  const stickers = new Map<number, Sticker>();
  for (const entry of listOf(list)) {
    const number = numberOf(entry?.[id]);
    if (number && !stickers.has(number)) stickers.set(number, { id: number, category: numberOf(entry[category]) ?? 0, type: numberOf(entry.type) || STICKER_TYPE });
  }
  return [...stickers.values()];
}
