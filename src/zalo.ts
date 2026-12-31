import { EventEmitter } from "node:events";
import { type CaptchaOptions, type PasswordLoginOptions, type ResetPasswordOptions, loginWithPassword, resetPassword } from "./auth/password.ts";
import { type QrLoginOptions, loginWithQr } from "./auth/qr.ts";
import { refresh } from "./auth/signed.ts";
import type { Address } from "./call/way.ts";
import type { Core } from "./core.ts";
import { ZaloError } from "./errors.ts";
import { listOf } from "./json.ts";
import { Boards } from "./features/boards.ts";
import { Business, QuickMessages } from "./features/business.ts";
import { type Call, Calls } from "./features/calls.ts";
import { Conversations } from "./features/conversations.ts";
import { Encrypted } from "./features/encrypted.ts";
import { Friends } from "./features/friends.ts";
import { Groups } from "./features/groups.ts";
import { History } from "./features/history.ts";
import { Media } from "./features/media.ts";
import { Messages } from "./features/messages.ts";
import { ProfileFeature } from "./features/profile.ts";
import { Stickers } from "./features/stickers.ts";
import type { Control, Deletion, GroupChange, Message, Reaction, Recall, Receipt, Typing } from "./model.ts";
import { type Answer, Caller, type EndpointName, type FilePart, type Params } from "./net/caller.ts";
import { HttpClient, type HttpOptions, LOOPBACK } from "./net/http.ts";
import type { Frame } from "./net/frames.ts";
import { DESKTOP, type Device, type Profile, type SavedSession, Session, newDevice } from "./net/session.ts";
import { type Arrival, Link, type LinkEnd } from "./realtime/link.ts";
import { readControls, readEntries, readGroupChange, readReactions, readReceipts, readTyping } from "./realtime/parse.ts";

export interface ZaloOptions {
  /** What we present ourselves as. */
  profile?: Partial<Profile>;
  /** Goes to `http.request` and to the connection, for a proxy for example. */
  agent?: HttpOptions["agent"];
  /** Of an earlier session of the same account. A new one looks like a new computer to the service. */
  device?: Device;
}

/** How tests reach a server on this machine. Not for anything else. */
export const TEST_SERVER = Symbol("test server");
export const TEST_RELAY = Symbol("test relay");

export interface ZaloEvents {
  /** A new message, also one that we have sent ourselves. */
  message: [message: Message];
  /** One that the service still had when this device was connected for the first time. */
  "old-message": [message: Message];
  recall: [recall: Recall];
  /** Deleted on another device of ours. */
  delete: [deletion: Deletion];
  reaction: [reaction: Reaction];
  /** Messages of ours have arrived. */
  delivered: [receipt: Receipt];
  /** Messages of ours were seen. */
  seen: [receipt: Receipt];
  /** We have read something on another device. */
  read: [receipt: Receipt];
  typing: [typing: Typing];
  /** Somebody calls. Nobody is told that it rings here until `ring`, and nothing is sent to a relay until `accept`. */
  call: [call: Call];
  /** Something about a group or its members is not what it was. */
  group: [change: GroupChange];
  /** Friends or requests are not what they were. */
  friend: [control: Control];
  /** Reminders, notes, polls or pinned messages are not what they were. */
  board: [control: Control];
  /** Pinned conversations, silence, labels, marks or settings are not what they were. */
  conversation: [control: Control];
  /** Everything that was done, whether it has an event of its own or not. */
  control: [control: Control];
  /** Every frame, for looking into what is not understood yet. */
  frame: [frame: Frame];
  connected: [];
  /** It tries again after so many ms. */
  disconnected: [why: LinkEnd, retryMs: number];
  /** The same session was opened somewhere else. It comes back after a minute; call `disconnect` if it should not. */
  replaced: [];
  /** The session is over. Sign in again. */
  expired: [];
  /** The session has changed and should be saved again. */
  session: [session: SavedSession];
}

/** What comes with these is sealed, also where the messages themselves do not say so. */
const SEALED = [513, 514, 515, 535, 551, 552, 713, 715];
const ARRANGING = ["pinned_convers", "mute", "label_convers", "mark_unread", "archived_chat", "my_settings"];
const SAVE_AFTER_MS = 1_000;

/** Errors of listeners end up where they would without this: nobody catches them, but everything else goes on first. */
function guarded(what: () => unknown): void {
  try {
    what();
  } catch (error) {
    process.nextTick(() => {
      throw error;
    });
  }
}

/** One account. Several of them work side by side. */
export class Zalo extends EventEmitter<ZaloEvents> {
  readonly media: Media;
  readonly messages: Messages;
  readonly calls: Calls;
  readonly encrypted: Encrypted;
  /** Older messages from the phone, and a backup for it. */
  readonly history: History;
  readonly friends: Friends;
  readonly groups: Groups;
  /** Polls, notes, reminders and pinned messages. */
  readonly boards: Boards;
  readonly conversations: Conversations;
  /** The account itself. */
  readonly profile: ProfileFeature;
  readonly stickers: Stickers;
  readonly quickMessages: QuickMessages;
  readonly business: Business;
  readonly #core: Core;
  readonly #ears = new Set<(control: Control) => void>();
  /** How to tell those who wait for the connection that it will not come. */
  readonly #connecting = new Set<() => void>();
  #saving: NodeJS.Timeout | undefined;

  private constructor(http: HttpClient, session: Session, options: ZaloOptions) {
    super();
    const link = new Link(http, session, {
      online: () => this.#tell("connected"),
      offline: (why, retryMs) => {
        if (why === "expired") this.#tell("expired");
        else if (retryMs !== undefined) {
          if (why === "elsewhere") this.#tell("replaced");
          this.#tell("disconnected", why, retryMs);
        }
      },
      frame: (frame, how) => this.#take(frame, how),
      moved: () => this.#core.changed(),
    });
    this.#core = {
      http,
      session,
      link,
      caller: new Caller(http, session),
      listen: (ear) => {
        this.#ears.add(ear);
        return () => this.#ears.delete(ear);
      },
      changed: () => {
        this.#saving ??= setTimeout(() => {
          this.#saving = undefined;
          this.emit("session", this.exportSession());
        }, SAVE_AFTER_MS);
      },
    };
    this.media = new Media(this.#core);
    this.messages = new Messages(this.#core, this.media);
    this.encrypted = new Encrypted(this.#core);
    this.messages.sealer = {
      isSealed: (thread) => this.encrypted.isWith(thread),
      send: (message) => (this.encrypted.isWith(message.thread) ? this.encrypted.send(message) : undefined),
    };
    this.calls = new Calls(this.#core, (call) => this.emit("call", call), (options as { [TEST_RELAY]?: Address })[TEST_RELAY]);
    this.history = new History(this.#core);
    this.friends = new Friends(this.#core);
    this.groups = new Groups(this.#core);
    this.boards = new Boards(this.#core);
    this.conversations = new Conversations(this.#core);
    this.profile = new ProfileFeature(this.#core);
    this.stickers = new Stickers(this.#core);
    this.quickMessages = new QuickMessages(this.#core);
    this.business = new Business(this.#core);
  }

  static #prepare(options: ZaloOptions): { http: HttpClient; session: Session } {
    const profile = { ...DESKTOP, ...options.profile };
    const test = (options as { [TEST_SERVER]?: string })[TEST_SERVER];
    const http = new HttpClient({ userAgent: profile.userAgent, ...(options.agent && { agent: options.agent }) }, test ? LOOPBACK : undefined);
    return { http, session: new Session(options.device ?? newDevice(profile.userAgent), profile, test ? new URL(test) : undefined) };
  }

  /** Signs in with a code that is scanned with the phone. */
  static async loginWithQR(options: QrLoginOptions & ZaloOptions): Promise<Zalo> {
    const { http, session } = Zalo.#prepare(options);
    await loginWithQr(http, session, options);
    return new Zalo(http, session, options).#named();
  }

  /** Signs in with a phone number and a password. The service may want a QR code anyway, with `serverCode` 18077. */
  static async loginWithPassword(options: PasswordLoginOptions & CaptchaOptions & ZaloOptions): Promise<Zalo> {
    const { http, session } = Zalo.#prepare(options);
    await loginWithPassword(http, session, options);
    return new Zalo(http, session, options).#named();
  }

  /** Sets a new password for a forgotten one, and signs in with it. Not tried with a real number yet. */
  static async resetPassword(options: ResetPasswordOptions & ZaloOptions): Promise<Zalo> {
    const { http, session } = Zalo.#prepare(options);
    await resetPassword(http, session, options);
    return new Zalo(http, session, options).#named();
  }

  /** Goes on with a session that was saved. Fails with `session-expired` if it is over. */
  static async resume(saved: SavedSession, options: Omit<ZaloOptions, "device" | "profile"> = {}): Promise<Zalo> {
    const { http } = Zalo.#prepare({ ...options, ...(saved?.profile && { profile: saved.profile }) });
    const session = Session.restore(saved);
    const zalo = new Zalo(http, session, options);
    // The servers may have changed.
    await zalo.refresh();
    return zalo.#named();
  }

  /** The details of a session no longer say what the account is called, so the profile has to. */
  async #named(): Promise<this> {
    const { session } = this.#core;
    if (!session.name) {
      // Being signed in matters more than the name.
      session.name = await this.profile.me().then(({ name }) => name, () => "");
      if (session.name) this.#core.changed();
    }
    return this;
  }

  /** The id of this account. */
  get id(): string {
    return this.#core.session.uid;
  }

  get name(): string {
    return this.#core.session.name;
  }

  /** The conversation with oneself, if the service has told. */
  get notes(): { type: "user"; id: string } | undefined {
    const id = this.#core.session.notesId;
    return id ? { type: "user", id } : undefined;
  }

  get isConnected(): boolean {
    return this.#core.link.isOnline;
  }

  /** Everything that `resume` needs. **Whoever has it has the account**: keep it like a password. */
  exportSession(): SavedSession {
    return this.#core.session.save();
  }

  /** Asks for the current key and servers of the session. Done by itself when signing in and resuming. Returns everything that the service says. */
  async refresh(): Promise<any> {
    const info = await refresh(this.#core.http, this.#core.session);
    this.#core.changed();
    return info;
  }

  /** Any endpoint. `imei`, `clientId` and what is the same every time are added if they are left out. */
  call<Name extends EndpointName>(name: Name, params?: Params<Name>, file?: FilePart): Promise<Answer<Name>> {
    return this.#core.caller.call(name, params, file);
  }

  /** Begins to receive events, and resolves once the connection is there. It comes back by itself until `disconnect`. */
  connect(): Promise<void> {
    if (this.isConnected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const good = () => done(resolve);
      const bad = () => done(() => reject(new ZaloError("session-expired", "the session has ended")));
      const given = () => done(() => reject(new ZaloError("cancelled", "disconnected before the connection was there")));
      const done = (what: () => void) => {
        this.off("connected", good);
        this.off("expired", bad);
        this.#connecting.delete(given);
        what();
      };
      this.on("connected", good);
      this.on("expired", bad);
      this.#connecting.add(given);
      this.#core.link.start();
    });
  }

  /** Ends the connection. The session stays good, and requests can still be sent. */
  disconnect(): void {
    this.#core.link.stop();
    for (const given of [...this.#connecting]) given();
    if (this.#saving) {
      clearTimeout(this.#saving);
      this.#saving = undefined;
      this.emit("session", this.exportSession());
    }
  }

  /** A listener that throws is a mistake of whoever uses this, and must not cost them the rest of a frame. */
  #tell<Name extends keyof ZaloEvents>(name: Name, ...about: ZaloEvents[Name]): void {
    guarded(() => (this.emit as (name: string, ...about: unknown[]) => boolean)(name, ...about));
  }

  #isNew(key: string): boolean {
    const isNew = this.#core.session.isNew(key);
    if (isNew) this.#core.changed();
    return isNew;
  }

  async #take(frame: Frame, how: Arrival): Promise<void> {
    this.#tell("frame", frame);
    const data = frame.body?.data;
    const own = this.id;
    if (await this.encrypted.hear(frame.cmd, data)) return;
    if (SEALED.includes(frame.cmd)) for (const entry of [...listOf(data?.msgs), ...listOf(data?.groupMsgs)]) entry.isE2EE = 1;
    for (const control of readControls(data)) this.#hear(control);
    for (const typing of readTyping(data, own)) this.#tell("typing", typing);
    for (const entry of readEntries(data, own)) {
      if (entry.is === "message") {
        const { message } = entry;
        const key = `${message.thread.type}/${message.thread.id}/${message.id}`;
        const { known } = this.#core.session;
        // One that comes just while the history is read is there as well, and is news all the same.
        if (how !== "pushed" && known.has(`o ${key}`)) continue;
        if (how === "history" && known.has(`m ${key}`)) continue;
        if (!this.#isNew(`${how === "history" ? "o" : "m"} ${key}`)) continue;
        if (message.content.kind === "unsupported" && message.content.why === "sealed") await this.encrypted.openMessage(message);
        this.#tell(how === "history" ? "old-message" : "message", message);
      } else if (entry.is === "recall") {
        const { recall } = entry;
        if (this.#isNew(`r ${recall.thread.type}/${recall.thread.id}/${recall.id}/${recall.clientId}`)) this.#tell("recall", recall);
      } else this.#tell("delete", entry.deletion);
    }
    for (const reaction of readReactions(data, own)) {
      if (this.#isNew(`e ${reaction.messageId}/${reaction.senderId}/${reaction.icon}/${reaction.timestamp}`)) this.#tell("reaction", reaction);
    }
    const receipts = readReceipts(frame.cmd, frame.sub, data, own);
    for (const receipt of receipts.delivered) this.#tell("delivered", receipt);
    for (const receipt of receipts.seen) this.#tell("seen", receipt);
    for (const receipt of receipts.read) this.#tell("read", receipt);
  }

  #hear(control: Control): void {
    for (const ear of [...this.#ears]) guarded(() => ear(control));
    this.#tell("control", control);
    const { type, act } = control;
    // What two people have pinned is said to be about friends, but it is not.
    if (act.startsWith("pin_") || ["reminder", "_topic", "_board"].some((part) => act.includes(part))) this.#tell("board", control);
    else if (type === "fr") this.#tell("friend", control);
    else if (type === "group") {
      const change = readGroupChange(control);
      if (change) this.#tell("group", change);
    } else if (ARRANGING.includes(type)) this.#tell("conversation", control);
  }
}
