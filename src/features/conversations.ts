import { createHash } from "node:crypto";
import { type Core, ask, check } from "../core.ts";
import { invalid, malformed } from "../errors.ts";
import { type Loose, idOf, isTrue, listOf, numberOf, textOf, unfold } from "../json.ts";
import type { Thread } from "../model.ts";

/** Colours are written as `#rrggbb`. */
export interface Label {
  id: number;
  name: string;
  color: string;
  threads: Thread[];
}

/** How the conversations of the account are arranged, on all of its devices. */
export class Conversations {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** Those at the top. */
  async pinned(): Promise<Thread[]> {
    return readNames((await ask(this.#core, "pinconvers.list"))?.conversations);
  }

  async pin(thread: Thread, isPinned = true): Promise<void> {
    await ask(this.#core, "pinconvers.updatev2", { actionType: isPinned ? 1 : 2, conversations: [nameOf(thread)] });
  }

  /** Silent ones, with the time in ms at which that ends, or `Infinity`. */
  async muted(): Promise<{ thread: Thread; until: number }[]> {
    const data = await ask(this.#core, "social.profile.getmute");
    const read = (list: Loose, type: Thread["type"]) =>
      listOf(list).flatMap((entry) => {
        const id = idOf(entry?.id);
        const seconds = numberOf(entry?.duration);
        if (!id || seconds === undefined) return [];
        return [{ thread: { type, id }, until: seconds < 0 ? Infinity : ((numberOf(entry.startTime) ?? 0) + seconds) * 1000 }];
      });
    return [...read(data?.chatEntries, "user"), ...read(data?.groupChatEntries, "group")];
  }

  /** For so many seconds, for ever if nothing is said, or no longer with 0. */
  async mute(thread: Thread, seconds = -1): Promise<void> {
    check(thread);
    await ask(this.#core, "social.profile.setmute", {
      toid: thread.id, duration: seconds === 0 ? -1 : Math.max(seconds, -1), action: seconds === 0 ? 3 : 1, startTime: Math.floor(Date.now() / 1000), muteType: thread.type === "group" ? 2 : 1,
    });
  }

  /** Those that were marked as unread by hand. */
  async marked(): Promise<Thread[]> {
    const lists = unfold((await ask(this.#core, "conv.getUnreadMark"))?.data);
    if (typeof lists !== "object" || lists === null) throw malformed("the marks could not be read");
    const read = (list: Loose, type: Thread["type"]) => listOf(list).flatMap((entry) => (idOf(entry?.id) ? [{ type, id: idOf(entry.id)! }] : []));
    return [...read(lists.convsUser, "user"), ...read(lists.convsGroup, "group")];
  }

  async mark(thread: Thread, isMarked = true): Promise<void> {
    check(thread);
    const [ours, others] = thread.type === "group" ? ["convsGroup", "convsUser"] : ["convsUser", "convsGroup"];
    // A mark only goes away with a later time than it was made at.
    const ts = this.#core.session.nextClientId();
    const imei = this.#core.session.device.id;
    const param = isMarked
      ? { [ours!]: [{ id: thread.id, cliMsgId: String(ts), fromUid: "0", ts }], [others!]: [], imei }
      : { [ours!]: [thread.id], [others!]: [], [`${ours}Data`]: [{ id: thread.id, ts }], [`${others}Data`]: [], imei };
    await ask(this.#core, isMarked ? "conv.addUnreadMark" : "conv.removeUnreadMark", { param: JSON.stringify(param) });
  }

  /** The service goes on delivering their messages like all others, so hiding them is up to you. `pin` is the MD5 of the four digits. */
  async hidden(): Promise<{ pin: string; threads: Thread[] }> {
    const data = await ask(this.#core, "hiddenconvers.get-all");
    // Taking a list that was not understood for an empty one would show what nobody should see.
    if (!Array.isArray(data?.threads)) throw malformed("the hidden conversations could not be read");
    const threads = data.threads.flatMap((entry: Loose) => (idOf(entry?.thread_id) ? [{ type: isTrue(entry.is_group) ? "group" : "user", id: idOf(entry.thread_id)! }] : []));
    return { pin: textOf(data.pin) ?? "", threads };
  }

  async hide(thread: Thread, isHidden = true): Promise<void> {
    check(thread);
    const list = JSON.stringify([{ thread_id: thread.id, is_group: thread.type === "group" ? 1 : 0 }]);
    await ask(this.#core, "hiddenconvers.add-remove", { add_threads: isHidden ? list : "[]", del_threads: isHidden ? "[]" : list });
  }

  /** Chooses the four digits that show hidden conversations. */
  async setHiddenPin(digits: string): Promise<void> {
    if (!/^\d{4}$/.test(digits)) throw invalid("these are not four digits");
    await ask(this.#core, "hiddenconvers.update-pin", { new_pin: createHash("md5").update(digits).digest("hex") });
  }

  async forgetHiddenPin(): Promise<void> {
    await ask(this.#core, "hiddenconvers.reset");
  }

  /** Conversations whose new messages go away by themselves. */
  async lifetimes(): Promise<{ thread: Thread; lifetimeMs: number }[]> {
    const data = await ask(this.#core, "conv.autodelete.getConvers");
    return listOf(data?.convers).flatMap((entry) => {
      const id = idOf(entry?.destId);
      const lifetimeMs = numberOf(entry?.ttl) ?? 0;
      return id && lifetimeMs > 0 ? [{ thread: { type: isTrue(entry.isGroup) ? "group" : "user", id } as Thread, lifetimeMs }] : [];
    });
  }

  /** From now on, messages go away for everyone after 1, 7 or 14 days, or stay with 0. */
  async setLifetime(thread: Thread, days: 0 | 1 | 7 | 14): Promise<void> {
    check(thread);
    await ask(this.#core, "conv.autodelete.updateConvers", { threadId: thread.id, isGroup: thread.type === "group" ? 1 : 0, ttl: days * 86_400_000 });
  }

  async labels(): Promise<Label[]> {
    return (await this.#labels()).entries.map(readLabel).filter((label) => label !== undefined).sort((a, b) => a.place - b.place).map(({ place: _, ...label }) => label);
  }

  /** The service only takes all labels at once, so they are read right before, and whatever is not understood goes back as it came. */
  async #labels(): Promise<{ entries: Loose[]; version: number }> {
    const data = await ask(this.#core, "convlabel.get");
    const entries = unfold(data?.labelData);
    // Sending back a list that was not understood would erase the labels.
    if (!Array.isArray(entries)) throw malformed("the labels could not be read");
    return { entries, version: numberOf(data.version) ?? 0 };
  }

  async #changeLabels(change: (entries: Loose[]) => Loose[]): Promise<Label[]> {
    const { entries, version } = await this.#labels();
    await ask(this.#core, "convlabel.update", { labelData: JSON.stringify(change(entries)), version });
    return this.labels();
  }

  async createLabel(name: string, color = "#0068ff"): Promise<Label[]> {
    if (!name.trim()) throw invalid("a label wants a name");
    return this.#changeLabels((entries) => {
      const after = (field: string) => Math.max(0, ...entries.map((entry) => numberOf(entry[field]) ?? 0)) + 1;
      return [...entries, { id: after("id"), text: name.trim(), textKey: "", conversations: [], color, offset: after("offset"), emoji: "", createTime: Date.now() }];
    });
  }

  /** Conversations keep a label that is renamed. */
  async changeLabel(id: number, change: { name?: string; color?: string }): Promise<Label[]> {
    return this.#changeLabels((entries) => {
      if (!entries.some((entry) => numberOf(entry.id) === id)) throw invalid("there is no such label");
      return entries.map((entry) => {
        if (numberOf(entry.id) !== id) return entry;
        const text = change.name?.trim() || entry.text;
        // The key stands for a name that the service translates.
        return { ...entry, text, color: change.color ?? entry.color, textKey: text === entry.text ? entry.textKey : "" };
      });
    });
  }

  async removeLabel(id: number): Promise<Label[]> {
    return this.#changeLabels((entries) => entries.filter((entry) => numberOf(entry.id) !== id));
  }

  /** A conversation has one label at most. Without an id it has none afterwards. */
  async setLabel(thread: Thread, id?: number): Promise<Label[]> {
    const name = nameOf(thread);
    return this.#changeLabels((entries) => {
      if (id !== undefined && !entries.some((entry) => numberOf(entry.id) === id)) throw invalid("there is no such label");
      return entries.map((entry) => {
        const others = listOf(entry.conversations).filter((other) => other !== name);
        return { ...entry, conversations: id !== undefined && numberOf(entry.id) === id ? [...others, name] : others };
      });
    });
  }

  /** Conversations that matter less, in the second box. */
  async setAside(): Promise<Thread[]> {
    const data = await ask(this.#core, "archivedchat.list", { version: 1 });
    return listOf(data?.items).flatMap((entry) => (idOf(entry?.id) ? [{ type: numberOf(entry.type) === 1 ? "group" : "user", id: idOf(entry.id)! } as Thread] : []));
  }

  async putAside(thread: Thread, isAside = true): Promise<void> {
    check(thread);
    await ask(this.#core, "archivedchat.update", { actionType: isAside ? 0 : 1, ids: [{ id: thread.id, type: thread.type === "group" ? 1 : 0 }], version: Date.now() });
  }

  /** Whether there are two boxes. */
  async useTwoBoxes(on: boolean): Promise<void> {
    // One field at a time, whatever the sample shows.
    await ask(this.#core, "setting.update", { archivedChatStatus: on ? 1 : 0 });
  }

  /**
   * Deletes everything at the service up to this message, for us. **This cannot be undone.** Read in the official client,
   * and not tried.
   */
  async deleteAll(thread: Thread, last: { id: string; clientId: string; senderId: string }): Promise<void> {
    check(thread);
    const conver = { ownerId: last.senderId, cliMsgId: last.clientId, globalMsgId: last.id };
    const params = { cliMsgId: this.#core.session.nextClientId(), conver, onlyMe: 1 };
    if (thread.type === "group") await ask(this.#core, "group.deleteconver", { ...params, grid: thread.id });
    else await ask(this.#core, "message.deleteconver", { ...params, toid: thread.id });
  }
}

/** Prefix of the id: `u` for one person, `g` for a group. */
function nameOf(thread: Thread): string {
  check(thread);
  return `${thread.type === "group" ? "g" : "u"}${thread.id}`;
}

function readNames(list: Loose): Thread[] {
  return listOf(list).flatMap((name) => {
    const [, kind, id] = /^([ug])(\d+)$/.exec(String(name)) ?? [];
    return id ? [{ type: kind === "g" ? "group" : "user", id } as Thread] : [];
  });
}

function readLabel(entry: Loose): (Label & { place: number }) | undefined {
  const id = numberOf(entry?.id);
  const name = textOf(entry?.text);
  if (id === undefined || !name) return undefined;
  return { id, name, color: textOf(entry.color) ?? "", threads: readNames(entry.conversations), place: numberOf(entry.offset) ?? Infinity };
}
