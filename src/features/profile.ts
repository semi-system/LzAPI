import { type Core, ask } from "../core.ts";
import { ZaloError, invalid, malformed } from "../errors.ts";
import { type Loose, idOf, isTrue, listOf, numberOf, textOf } from "../json.ts";
import { type Person, readPerson } from "./friends.ts";

/** What the service keeps about how others see and reach the account. The names are those of the service. */
export interface AccountSettings {
  /** Whether others learn that a message was seen. Without it, we do not learn it of them either. */
  display_seen_status: 0 | 1;
  show_online_status: 0 | 1;
  /** Not at all, with the year, or without it. */
  view_birthday: 0 | 1 | 2;
  /** Everybody, or only friends. */
  receive_message: 1 | 2;
  /** Only friends, everybody, or friends and whoever we have written with. */
  accept_stranger_call: 2 | 3 | 4;
  add_friend_via_phone: 0 | 1;
  add_friend_via_qr: 0 | 1;
  add_friend_via_group: 0 | 1;
  add_friend_via_contact: 0 | 1;
  display_on_recommend_friend: 0 | 1;
}


/** The account itself. */
export class ProfileFeature {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  async me(): Promise<Person> {
    const person = readPerson(await this.#raw());
    if (!person) throw malformed("the own profile could not be read");
    return person;
  }

  async #raw(): Promise<Loose> {
    return (await ask(this.#core, "social.profile.me-v2"))?.profile;
  }

  /** All three only go together. The birthday is written like `1990-02-01`. */
  async change(about: { name: string; birthday: string; gender: "male" | "female" }): Promise<void> {
    if (!about.name.trim() || !/^\d{4}-\d\d-\d\d$/.test(about.birthday)) throw invalid("this wants a name and a birthday like 1990-02-01");
    // A business has to say again what it does, or the service forgets it.
    if ((numberOf((await this.#raw())?.bizPkg?.pkgId) ?? 0) !== 0) throw invalid("a business has to be changed with the official client");
    const profile = JSON.stringify({ name: about.name.trim(), dob: about.birthday, gender: about.gender === "female" ? 1 : 0 });
    await ask(this.#core, "social.profile.update", { profile, biz: "{}" });
  }

  /** A few words about ourselves, or none. The service says yes, but does not always keep them. */
  async setAbout(words: string): Promise<void> {
    await ask(this.#core, "social.profile.status", { status: words.trim() });
  }

  /** A square JPEG, with its side in pixels. */
  async setAvatar(jpeg: Uint8Array, side = 640): Promise<void> {
    const size = { width: side, height: side };
    const metaData = JSON.stringify({ origin: size, processed: { ...size, size: jpeg.length } });
    await ask(this.#core, "profile.upavatar", { avatarSize: 120, clientId: String(this.#core.session.nextClientId()), metaData }, { name: "blob", bytes: jpeg });
  }

  /** Pictures that we show or have shown, the present one first. */
  async avatars(): Promise<{ id: string; url: string }[]> {
    const data = await ask(this.#core, "social.avatar-list", { page: 1, count: 50, albumId: "0" });
    return listOf(data?.photos).flatMap((photo) => {
      // The others are of a kind that few programs can show.
      const [id, url] = [idOf(photo?.photoId), textOf(photo?.bkUrl) ?? textOf(photo?.url)];
      return id && url ? [{ id, url }] : [];
    });
  }

  async reuseAvatar(id: string): Promise<void> {
    await ask(this.#core, "social.reuse-avatar", { photoId: id, isPostSocial: 0 });
  }

  /** Deletes one for good. */
  async deleteAvatar(id: string): Promise<void> {
    const answer = await ask(this.#core, "social.del-avatars", { delPhotos: JSON.stringify([{ photoId: id }]) });
    if (!listOf(answer?.delPhotoIds).map(idOf).includes(id)) throw new ZaloError("rejected", "the service kept this picture");
  }

  async settings(): Promise<Partial<AccountSettings>> {
    const data = await ask(this.#core, "setting.me");
    return Object.fromEntries(Object.entries(data ?? {}).flatMap(([name, value]) => (typeof value === "boolean" ? [[name, value ? 1 : 0]] : typeof value === "number" ? [[name, value]] : [])));
  }

  async setSetting<Name extends keyof AccountSettings>(name: Name, value: AccountSettings[Name]): Promise<void> {
    await ask(this.#core, "setting.update", { [name]: value });
  }

  /** Tells friends that we are online, if `show_online_status` is on. Never sent by itself. */
  async tellOnline(): Promise<void> {
    await ask(this.#core, "social.profile.ping", { status: 1 });
  }

  /** Tells friends that we are gone. Never sent by itself. */
  async tellAway(): Promise<void> {
    await ask(this.#core, "social.profile.deactive");
  }

  /** When somebody was here last, in ms, or 0 if they do not tell. */
  async lastOnline(id: string): Promise<number> {
    return numberOf((await ask(this.#core, "social.profile.lastOnline", { uid: id, conv_type: 1 }))?.lastOnline) ?? 0;
  }

  /** Who is behind a `globalId`, which means the same person for everyone. */
  async personBehind(globalId: string): Promise<string | undefined> {
    const answer = await ask(this.#core, "gid.decrypt", { globalUids: JSON.stringify([globalId]) });
    return idOf(answer?.data?.[globalId]) ?? idOf(answer?.[globalId]);
  }

  /** The other way round. At most 50 at a time. */
  async globalIds(ids: string[]): Promise<Map<string, string>> {
    return globalIds(this.#core, ids);
  }

  /** The devices on which the account is signed in. Read in the official client, and not tried. */
  async devices(): Promise<unknown> {
    return ask(this.#core, "devices.linked");
  }

  /** Whether the account was verified. */
  async isVerified(): Promise<boolean> {
    return (numberOf((await ask(this.#core, "social.profile.verification.status"))?.status) ?? -5) > 0;
  }

  /** Ends this session for good. Read in the official client, and not tried. */
  async logOut(): Promise<void> {
    await ask(this.#core, "v2.login.logOut", { time: Math.floor(Date.now() / 1000) });
  }

  async hasTwoBoxes(): Promise<boolean> {
    return isTrue((await ask(this.#core, "setting.me"))?.archived_chat_status);
  }
}

export async function globalIds(core: Core, ids: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (let from = 0; from < ids.length; from += 50) {
    const some = ids.slice(from, from + 50);
    const answer = await ask(core, "gid.encrypt", { noiseUids: JSON.stringify(some) });
    for (const id of some) {
      const global = textOf(answer?.data?.[id]) ?? textOf(answer?.[id]);
      if (global) found.set(id, global);
    }
  }
  return found;
}
