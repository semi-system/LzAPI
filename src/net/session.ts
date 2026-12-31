import { createHash, randomUUID } from "node:crypto";
import { SessionKey } from "../crypto/request.ts";
import { ZaloError, malformed } from "../errors.ts";
import { type Loose, idOf, listOf, textOf } from "../json.ts";
import { Cookies } from "./cookies.ts";
import { parseUrl } from "./hosts.ts";

/** Which kind of client we present ourselves as. */
export interface Profile {
  type: number;
  version: number;
  userAgent: string;
  computerName: string;
}

export const DESKTOP: Profile = { type: 23, version: 690, userAgent: "ZaloPC-linux-23v690", computerName: "PC" };

/** Made once per account and kept: a new one looks like a new computer to the service. */
export interface Device {
  id: string;
  firstLaunchMs: number;
}

export function newDevice(userAgent = DESKTOP.userAgent): Device {
  return { id: `${randomUUID()}-${createHash("md5").update(userAgent).digest("hex")}`, firstLaunchMs: Date.now() };
}

/** Up to where a queue was read. */
export interface Cursor {
  lastId: string;
  /** Its first reading was cut short, so that history still follows. */
  history?: boolean;
}

/** Everything that is needed to go on later. **Whoever has it has the account**: keep it like a password. */
export interface SavedSession {
  version: 1;
  uid: string;
  name: string;
  /** The conversation with oneself, if the service has told. */
  notesId: string | undefined;
  key: string;
  cookies: string;
  device: Device;
  profile: Profile;
  auth: string;
  sockets: string[];
  services: Record<string, string[]>;
  cursors: Record<string, Cursor>;
  /** The latest messages that were handed on, because the queues bring them once more. */
  known: string[];
  /** The key for the history of phones with Android. It should stay the same. */
  archiveKey?: string;
}

const AUTH = "https://wpa.chat.zalo.me";
/** Where to go when the list of the service has no address that we trust. */
const USUAL_HOSTS: Record<string, string> = {
  profile: "https://tt-profile-wpa.chat.zalo.me",
  conversation: "https://tt-convers-wpa.chat.zalo.me",
  chat: "https://tt-chat3-wpa.chat.zalo.me",
  group: "https://tt-group-wpa.chat.zalo.me",
  file: "https://tt-files-wpa.chat.zalo.me",
  sticker: "https://tt-sticker-wpa.chat.zalo.me",
  reaction: "https://reaction.chat.zalo.me",
  label: "https://tt-label-wpa.chat.zalo.me",
  group_board: "https://groupboard-wpa.chat.zalo.me",
  friend_board: "https://friendboard-wpa.chat.zalo.me",
  friend: "https://tt-friend-wpa.chat.zalo.me",
  voice_call: "https://voicecall-wpa.chat.zalo.me",
  zwid: "https://zwid.api.zalo.me",
  backuppcmobile: "https://bkpc2mb.zaloapp.com",
  zimsg: "https://zimsg.chat.zalo.me",
  aext: "https://aextra-wpa.chat.zalo.me",
};

/** Ids that are kept to notice what comes a second time, and how many of them are saved. */
const MOST_KNOWN = 5_000;
const MOST_SAVED = 1_000;

/** The state of one signed-in account. */
export class Session {
  uid = "";
  name = "";
  notesId: string | undefined;
  key!: SessionKey;
  cookies = new Cookies();
  readonly device: Device;
  readonly profile: Profile;
  auth: URL;
  sockets: URL[] = [];
  services: Record<string, string[]> = {};
  cursors = new Map<string, Cursor>();
  /** What was handed on already, oldest first. */
  readonly known = new Set<string>();
  archiveKey: string | undefined;
  #lastClientId = 0;

  constructor(device: Device, profile: Profile, auth: URL = new URL(AUTH)) {
    this.device = device;
    this.profile = profile;
    this.auth = auth;
  }

  static restore(saved: SavedSession): Session {
    if (saved?.version !== 1 || !saved.uid || !saved.key || !saved.device?.id || !URL.canParse(saved.auth)) {
      throw malformed("a saved session of an unknown form");
    }
    const session = new Session(saved.device, saved.profile, new URL(saved.auth));
    session.uid = saved.uid;
    session.name = saved.name;
    session.notesId = saved.notesId;
    session.key = new SessionKey(saved.key);
    session.cookies = Cookies.fromHeader(saved.cookies);
    session.sockets = saved.sockets.map((url) => new URL(url));
    session.services = saved.services;
    session.cursors = new Map(Object.entries(saved.cursors ?? {}));
    for (const key of saved.known ?? []) session.known.add(key);
    session.archiveKey = saved.archiveKey;
    return session;
  }

  save(): SavedSession {
    return {
      version: 1,
      uid: this.uid,
      name: this.name,
      notesId: this.notesId,
      key: this.key.toBase64(),
      cookies: this.cookies.header,
      device: this.device,
      profile: this.profile,
      auth: this.auth.href,
      sockets: this.sockets.map((url) => url.href),
      services: this.services,
      cursors: Object.fromEntries(this.cursors),
      known: [...this.known].slice(-MOST_SAVED),
      ...(this.archiveKey && { archiveKey: this.archiveKey }),
    };
  }

  /** Takes over what `getLoginInfo` says. Changes nothing if something is missing. */
  take(info: Loose, trusts: (url: URL) => boolean): void {
    const trusted = (list: Loose) => listOf(list).map(parseUrl).filter((url) => url !== undefined && trusts(url)) as URL[];
    const uid = idOf(info?.uid) ?? idOf(info?.userId);
    const key = textOf(info?.zpw_enk);
    const sockets = trusted(info?.zpw_ws);
    if (!uid || !key || sockets.length === 0) throw malformed("the details of the session are incomplete");
    const services: Record<string, string[]> = {};
    for (const [service, hosts] of Object.entries(info.zpw_service_map_v3 ?? {})) {
      const urls = trusted(hosts);
      if (urls.length > 0) services[service] = urls.map((url) => url.href);
    }
    this.key = new SessionKey(key);
    this.uid = uid;
    this.name = textOf(info.display_name) ?? textOf(info.account?.display_name) ?? this.name;
    this.notesId = idOf(info.send2me_id);
    this.sockets = sockets;
    this.services = services;
  }

  hosts(service: string): string[] {
    if (service === "auth") return [this.auth.href];
    const hosts = this.services[service] ?? (USUAL_HOSTS[service] ? [USUAL_HOSTS[service]] : []);
    if (hosts.length === 0) throw new ZaloError("rejected", `the service offers no ${service} to this account`);
    return hosts;
  }

  /** Whether this comes for the first time. */
  isNew(key: string): boolean {
    if (this.known.has(key)) return false;
    this.known.add(key);
    if (this.known.size > MOST_KNOWN) this.known.delete(this.known.values().next().value!);
    return true;
  }

  /** The time in ms, but always larger than the last one. */
  nextClientId(): number {
    this.#lastClientId = Math.max(Date.now(), this.#lastClientId + 1);
    return this.#lastClientId;
  }
}
