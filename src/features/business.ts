/**
 * What the official client offers to businesses. All of it was read there, except for quick messages, and **only
 * `autoReplies`, `banks` and `bankAccounts` were tried with the service**. Answers are given as they come where their form is not known.
 */

import { type Core, ask } from "../core.ts";
import { invalid } from "../errors.ts";
import { type Loose, isTrue, listOf, numberOf, textOf } from "../json.ts";
import type { Thread } from "../model.ts";
import type { FileInput } from "./media.ts";
import { readFile } from "node:fs/promises";

/** A text that was prepared. */
export interface QuickMessage {
  id: number;
  keyword: string;
  text: string;
}

export interface AutoReply {
  id: number;
  isOn: boolean;
  text: string;
  /** In ms. */
  startsAt: number;
  endsAt: number;
  recurrence: string[];
  /** For whom it is: 0 is everyone, as other clients say. */
  scope: number;
  userIds: string[];
}

export interface Product {
  name: string;
  /** Digits, or empty. */
  price?: string;
  description?: string;
  /** Addresses from `uploadPhoto`. */
  photos?: string[];
  currency?: string;
}

/** Texts that were prepared. The service has room for a few. Seen working. */
export class QuickMessages {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  async list(): Promise<QuickMessage[]> {
    const data = await ask(this.#core, "quickmessage.list", { version: 0, lang: 0 });
    return listOf(data?.items).flatMap((entry) => {
      const id = numberOf(entry?.id);
      const text = textOf(entry?.message?.title);
      return id !== undefined && text ? [{ id, keyword: textOf(entry.keyword) ?? "", text }] : [];
    });
  }

  async create(keyword: string, text: string): Promise<void> {
    await ask(this.#core, "quickmessage.create", words(keyword, text));
  }

  async change(id: number, keyword: string, text: string): Promise<void> {
    await ask(this.#core, "quickmessage.update", { itemId: id, ...words(keyword, text) });
  }

  async remove(...ids: number[]): Promise<void> {
    await ask(this.#core, "quickmessage.delete", { itemIds: ids });
  }
}

function words(keyword: string, text: string) {
  if (!/^\S{1,20}$/.test(keyword.trim()) || !text.trim()) throw invalid("this wants a word of at most 20 letters, and a text");
  return { keyword: keyword.trim(), message: { title: text.trim(), params: "" }, type: 0 };
}

export class Business {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  async autoReplies(): Promise<AutoReply[]> {
    const data = await ask(this.#core, "autoreply.list", { version: 0 });
    return listOf(data?.item ?? data?.items).map((entry) => ({
      id: numberOf(entry?.id) ?? 0,
      isOn: isTrue(entry?.enable),
      text: textOf(entry?.content) ?? "",
      startsAt: numberOf(entry?.startTime) ?? 0,
      endsAt: numberOf(entry?.endTime) ?? 0,
      recurrence: listOf(entry?.recurrence).map(String),
      scope: numberOf(entry?.scope) ?? 0,
      userIds: listOf(entry?.uids).map(String),
    }));
  }

  /** Returns what the service answers. */
  createAutoReply(reply: Omit<AutoReply, "id">): Promise<unknown> {
    return ask(this.#core, "autoreply.create", writeReply(reply));
  }

  changeAutoReply(reply: AutoReply): Promise<unknown> {
    return ask(this.#core, "autoreply.update", { ...writeReply(reply), id: reply.id });
  }

  async removeAutoReply(id: number): Promise<void> {
    await ask(this.#core, "autoreply.delete", { id });
  }

  /** Switches the catalogues on or off. */
  async useCatalogs(on: boolean): Promise<void> {
    await ask(this.#core, "prodcatalog.catalog.register", { enable: on ? 1 : 0 });
  }

  /** All catalogues, as the service sends them. Refused with 113 for an account that is no business. */
  async catalogs(): Promise<unknown[]> {
    return this.#pages((page) => ask(this.#core, "prodcatalog.catalog.list", { version_list_catalog: 0, limit: 20, last_product_id: -1, page }));
  }

  createCatalog(name: string, photo = ""): Promise<unknown> {
    return ask(this.#core, "prodcatalog.catalog.create", { catalog_name: name, catalog_photo: photo });
  }

  changeCatalog(id: string, name: string): Promise<unknown> {
    return ask(this.#core, "prodcatalog.catalog.update", { catalog_id: id, catalog_name: name });
  }

  async removeCatalog(id: string): Promise<void> {
    await ask(this.#core, "prodcatalog.catalog.delete", { catalog_id: id });
  }

  /** All products of a catalogue, as the service sends them. */
  async products(catalog: string): Promise<unknown[]> {
    let last = "-1";
    return this.#pages(async (page) => {
      const data = await ask(this.#core, "prodcatalog.product.list", { catalog_id: catalog, limit: 100, version_catalog: 0, last_product_id: last, page });
      last = String(listOf(data?.items)[0]?.product_id ?? last);
      return data;
    });
  }

  product(id: string): Promise<unknown> {
    return ask(this.#core, "prodcatalog.product.view", { product_id: id });
  }

  createProduct(catalog: string, product: Product): Promise<unknown> {
    return ask(this.#core, "prodcatalog.product.create", { ...writeProduct(product), catalog_id: catalog, create_time: Date.now() });
  }

  /** `createdAt` is the `create_time` that came with it. */
  changeProduct(catalog: string, id: string, product: Product, createdAt: number): Promise<unknown> {
    return ask(this.#core, "prodcatalog.product.update", { ...writeProduct(product), product_id: id, catalog_id: catalog, create_time: createdAt });
  }

  async removeProducts(catalog: string, ...ids: string[]): Promise<void> {
    if (ids.length === 1) await ask(this.#core, "prodcatalog.product.delete", { product_id: ids[0], catalog_id: catalog });
    else if (ids.length > 1) await ask(this.#core, "prodcatalog.product.mdelete", { product_ids: ids, catalog_id: catalog });
  }

  /** For a product. Returns what the service answers, which has the address. */
  async uploadPhoto(file: FileInput): Promise<unknown> {
    const { name, bytes } = typeof file === "string" ? { name: file.split(/[/\\]/).at(-1)!, bytes: await readFile(file) } : file;
    const params = { totalChunk: 1, fileName: name, clientId: this.#core.session.nextClientId(), totalSize: bytes.length, chunkId: 1, toid: this.#core.session.uid };
    return ask(this.#core, "product.upload.photo", params, { name, bytes });
  }

  /** The banks that are known, as the service sends them. */
  banks(): Promise<unknown> {
    return ask(this.#core, "transfer.conf");
  }

  /** The bank accounts that we have saved, as the service sends them. */
  bankAccounts(page = 0): Promise<unknown> {
    return ask(this.#core, "transfer.list", { page, limit: 20 });
  }

  /** `bin` is the number of the bank. */
  addBankAccount(account: { bin: number; number: string; holder: string }): Promise<unknown> {
    return ask(this.#core, "transfer.create", { bin: account.bin, bank_number: account.number, holder_name: account.holder });
  }

  changeBankAccount(id: number, account: { bin: number; number: string; holder: string }): Promise<unknown> {
    return ask(this.#core, "transfer.update", { account_id: id, bin: account.bin, bank_number: account.number, holder_name: account.holder });
  }

  async removeBankAccount(id: number, isDefault = false): Promise<void> {
    await ask(this.#core, "transfer.delete", { account_id: id, is_default: isDefault });
  }

  /** Sends a bank account as a card. */
  sendBankCard(thread: Thread, account: { bin: number; number: string; holder: string }): Promise<unknown> {
    const now = this.#core.session.nextClientId();
    return ask(this.#core, "transfer.card", {
      binBank: account.bin, numAccBank: account.number, nameAccBank: account.holder, cliMsgId: now, tsMsg: now, destUid: thread.id, destType: thread.type === "group" ? 1 : 0,
    });
  }

  async #pages(ask: (page: number) => Promise<Loose>): Promise<unknown[]> {
    const items: unknown[] = [];
    for (let page = 0; page < 100; page++) {
      const data = await ask(page);
      items.push(...listOf(data?.items));
      if (!isTrue(data?.has_more)) break;
    }
    return items;
  }
}

function writeReply(reply: Omit<AutoReply, "id">) {
  return { enable: reply.isOn, content: reply.text, startTime: reply.startsAt, endTime: reply.endsAt, recurrence: reply.recurrence, scope: reply.scope, uids: reply.userIds };
}

function writeProduct(product: Product) {
  return { product_name: product.name, price: product.price ?? "", description: product.description ?? "", product_photos: product.photos ?? [], currency_unit: product.currency ?? "₫" };
}
