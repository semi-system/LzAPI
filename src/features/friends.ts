import { type Core, ask } from "../core.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, firstText, idOf, isTrue, listOf, numberOf, textOf } from "../json.ts";

const AVATAR = 240;
/** The number belongs to nobody, or to someone who does not want to be found by it. */
const NOBODY = [216, 219];
const RECEIVED = 2;
const TOGETHER = 50;

export interface Person {
  id: string;
  /** What we call them, or what they call themselves. */
  name: string;
  /** What they call themselves. */
  ownName: string;
  avatar: string;
  cover: string;
  /** What they say about themselves. */
  about: string;
  /** Such as `01/02/1990`, or empty. */
  birthday: string;
  gender: "male" | "female" | undefined;
  /** If they show it to us. */
  phone: string;
  isFriend: boolean;
  isBlocked: boolean;
  /** Not a person but an official account. */
  isOfficial: boolean;
  /** In ms, or 0 if they do not tell. */
  lastActive: number;
  /** As the service sent it. */
  raw: unknown;
}

export interface FriendRequest {
  person: Person;
  message: string;
}

/** Someone whom the service thinks we may know. */
export interface Suggestion {
  person: Person;
  source: number;
  kind: number;
}

/** The service writes the same things in two ways. */
export function readPerson(value: Loose): Person | undefined {
  const id = idOf(value?.userId) ?? idOf(value?.uid) ?? idOf(value?.id);
  if (!id) return undefined;
  const ownName = firstText(value, "zaloName", "zalo_name") ?? "";
  // Official accounts have some of these fields as well, with something in them that means nothing.
  const isOfficial = (numberOf(value.type) ?? 0) >= 1;
  const gender = numberOf(value.gender);
  return {
    id,
    name: firstText(value, "displayName", "display_name", "dName", "dpn") ?? ownName,
    ownName,
    avatar: textOf(value.avatar) ?? "",
    cover: textOf(value.cover) ?? "",
    about: textOf(value.status) ?? "",
    birthday: isOfficial ? "" : (textOf(value.sdob) ?? ""),
    gender: isOfficial ? undefined : gender === 0 ? "male" : gender === 1 ? "female" : undefined,
    phone: firstText(value, "phoneNumber", "phone_number") ?? "",
    isFriend: isTrue(value.isFr),
    isBlocked: isTrue(value.isBlocked),
    isOfficial,
    lastActive: numberOf(value.lastActionTime) ?? 0,
    raw: value,
  };
}

const people = (list: Loose[]) => list.map(readPerson).filter((person) => person !== undefined);

export class Friends {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** All friends, with the names that we gave to them. */
  async list(): Promise<Person[]> {
    const [data, names] = await Promise.all([
      ask(this.#core, "social.friend.getfriends", { incInvalid: 1, page: 1, count: 20000, avatar_size: 160, actiontime: 0 }),
      // They are extra, so failing to get them does no harm.
      this.aliases().catch(() => new Map<string, string>()),
    ]);
    return people(listOf(Array.isArray(data) ? data : data?.friends)).map((person) => ({ ...person, name: names.get(person.id) ?? person.name }));
  }

  /** The names that we gave to friends, by their ids. */
  async aliases(): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let page = 1; page <= 20; page++) {
      const list = listOf((await ask(this.#core, "alias.list", { page, count: 500 }))?.items);
      for (const item of list) {
        const [id, name] = [idOf(item?.userId), textOf(item?.alias)];
        if (id && name) names.set(id, name);
      }
      if (list.length < 500) break;
    }
    return names;
  }

  /** People by their ids, friends or not. Those that cannot be had are missing. */
  async profiles(ids: string[]): Promise<Person[]> {
    const found: Person[] = [];
    for (let from = 0; from < ids.length; from += TOGETHER) {
      const some = ids.slice(from, from + TOGETHER);
      const data = await ask(this.#core, "social.friend.getprofiles.v2", {
        phonebook_version: 0, friend_pversion_map: some.map((id) => `${id}_0`), avatar_size: AVATAR, show_online_status: 1,
      });
      for (const id of some) {
        const person = readPerson(data?.changed_profiles?.[id]);
        if (person) found.push({ ...person, id });
      }
    }
    return found;
  }

  async profile(id: string): Promise<Person | undefined> {
    return (await this.profiles([id]))[0];
  }

  /** The address of someone's picture as large as there is, or empty. */
  async largeAvatar(id: string): Promise<string> {
    const data = await ask(this.#core, "social.profile.avatar", { fid: id });
    return firstText(data, "full_avatar", "bk_full_avatar") ?? "";
  }

  /** `undefined` if nobody can be found by it. The service counts these questions and limits them. A leading 0 stands for Vietnam. */
  async findByPhone(phone: string): Promise<Person | undefined> {
    try {
      return readPerson(await ask(this.#core, "friend.profile.get", { phone: internationalPhone(phone) }));
    } catch (error) {
      if (error instanceof ZaloError && NOBODY.includes(error.serverCode ?? 0)) return undefined;
      throw error;
    }
  }

  /** Several numbers at once. The answer has those that were found, by the number as it was asked for. */
  async findByPhones(phones: string[]): Promise<Map<string, Person>> {
    const asked = new Map(phones.map((phone) => [internationalPhone(phone), phone]));
    const data = await ask(this.#core, "friend.profile.multiget", { phones: [...asked.keys()] });
    const found = new Map<string, Person>();
    for (const [phone, about] of Object.entries(data ?? {})) {
      const person = readPerson(about);
      if (person) found.set(asked.get(phone) ?? phone, person);
    }
    return found;
  }

  /** `undefined` if there is nobody. */
  async findByUsername(name: string): Promise<Person | undefined> {
    try {
      return readPerson(await ask(this.#core, "friend.search.by-user-name", { user_name: name, avatar_size: AVATAR }));
    } catch (error) {
      if (error instanceof ZaloError && NOBODY.includes(error.serverCode ?? 0)) return undefined;
      throw error;
    }
  }

  /** Those who want to become friends. */
  async received(): Promise<FriendRequest[]> {
    return this.#recommended((about, person, kind) => (kind === RECEIVED ? { person, message: textOf(about.recommInfo?.message) ?? "" } : undefined));
  }

  /** People whom the service thinks we may know. */
  async suggestions(): Promise<Suggestion[]> {
    return this.#recommended((about, person, kind) =>
      kind !== RECEIVED && !person.isFriend && !person.isBlocked ? { person, source: numberOf(about.recommSrc) ?? -1, kind } : undefined,
    );
  }

  async #recommended<T>(read: (about: Loose, person: Person, kind: number) => T | undefined): Promise<T[]> {
    const data = await ask(this.#core, "friend.recommendsv2.list");
    return listOf(data?.recommItems).flatMap((item) => {
      const about = item?.dataInfo;
      const person = readPerson(about);
      const kind = numberOf(about?.recommType);
      const found = person && kind !== undefined ? read(about, person, kind) : undefined;
      return found ? [found] : [];
    });
  }

  /** Those whom we have asked. */
  async sent(): Promise<FriendRequest[]> {
    const data = await ask(this.#core, "friend.requested.list");
    return Object.values(data ?? {}).flatMap((about: Loose) => {
      const person = readPerson(about);
      return person ? [{ person, message: textOf(about.fReqInfo?.message) ?? "" }] : [];
    });
  }

  /** Asks someone to become a friend. */
  async request(id: string, message: string): Promise<void> {
    await ask(this.#core, "friend.sendreq", { toid: id, msg: message, srcParams: JSON.stringify({ uidTo: id }) });
  }

  /** Takes our request back. */
  async takeBack(id: string): Promise<void> {
    await ask(this.#core, "friend.undo", { fid: id });
  }

  async accept(id: string): Promise<void> {
    await ask(this.#core, "friend.accept", { fid: id });
  }

  async reject(id: string): Promise<void> {
    await ask(this.#core, "friend.reject", { fid: id });
  }

  /** Not to be suggested again. */
  async dismiss(suggestion: Suggestion): Promise<void> {
    await ask(this.#core, "friend.recommendsv2.remove", { uid: suggestion.person.id, src: suggestion.source, type: suggestion.kind });
  }

  /** Takes the mark off requests that we have received. Nobody else is told. Not tried. */
  async markRequestsRead(ids: string[]): Promise<void> {
    if (ids.length > 0) await ask(this.#core, "friend.recommendsv2.read-requests", { uids_seen: ids });
  }

  async remove(id: string): Promise<void> {
    await ask(this.#core, "friend.remove", { fid: id });
  }

  /** Refuses the messages of a person. */
  async block(id: string): Promise<void> {
    await ask(this.#core, "friend.block", { fid: id });
  }

  async unblock(id: string): Promise<void> {
    await ask(this.#core, "friend.unblock", { fid: id });
  }

  /** People whose messages we refuse. */
  async blocked(): Promise<Person[]> {
    const found: Person[] = [];
    for (let page = 1; page <= 50; page++) {
      const data = await ask(this.#core, "friend.blocklistv2", { page, count: 50, avatar: 120 });
      found.push(...people(listOf(data?.profiles)));
      if (!isTrue(data?.hasMore)) break;
    }
    return found;
  }

  /** The same for an official account. The service says yes, but its profile may go on saying that it is not blocked. */
  async blockOfficial(id: string, isBlocked = true): Promise<void> {
    await ask(this.#core, isBlocked ? "social.oa.block" : "social.oa.unblock", { oaid: id });
  }

  /** Whether a friend sees what we post. */
  async hideFeed(id: string, isHidden = true): Promise<void> {
    await ask(this.#core, "friend.feed.block", { fid: id, isBlockFeed: isHidden ? 1 : 0 });
  }

  /** Gives a friend a name that only we see, or takes it away if it is empty. */
  async rename(id: string, name: string): Promise<void> {
    if (name.trim()) await ask(this.#core, "alias.update", { friendId: id, alias: name.trim() });
    else await ask(this.#core, "alias.remove", { friendId: id });
  }

  /** How we stand to a person. */
  async status(id: string): Promise<{ isFriend: boolean; haveAsked: boolean; hasAskedUs: boolean }> {
    const data = await ask(this.#core, "friend.reqstatus", { fid: id });
    return { isFriend: isTrue(data?.is_friend), haveAsked: isTrue(data?.is_requested), hasAskedUs: isTrue(data?.is_requesting) };
  }

  /** The ids of groups that someone is in as well. */
  async groupsWith(id: string): Promise<string[]> {
    const data = await ask(this.#core, "friend.group.related", { friend_ids: JSON.stringify([id]) });
    return listOf(data?.groupRelateds?.[id]).flatMap((group) => idOf(group) ?? []);
  }

  /** The address of a picture with the code that leads to a person. */
  async code(id: string): Promise<string> {
    const url = textOf((await ask(this.#core, "friend.mget-qr", { fids: [id] }))?.[id]);
    if (!url) throw malformed("the service gave no code for this person");
    return url;
  }
}

/** As the service wants it: digits only, with the country. */
export function internationalPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const whole = digits.startsWith("0") && !phone.trimStart().startsWith("+") ? `84${digits.slice(1)}` : digits;
  if (whole.length < 9 || whole.length > 15) throw invalid("this is no whole phone number");
  return whole;
}
