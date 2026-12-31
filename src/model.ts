/** One person or one group. */
export interface Thread {
  type: "user" | "group";
  id: string;
}

export const user = (id: string): Thread => ({ type: "user", id });
export const group = (id: string): Thread => ({ type: "group", id });

/** How a part of a text looks. Places count UTF-16 units, like strings in JavaScript. */
export interface Style {
  start: number;
  length: number;
  /**
   * One or several, separated by commas: `b`, `i`, `u`, `s`; `c_db342e`, `c_f27806`, `c_f7b503`, `c_15a85f` for colours;
   * `f_13` small, `f_18` and `f_20` large; `lst_1` points and `lst_2` numbers in front of lines; `ind_10`… indents.
   */
  look: string;
}

export interface Mention {
  /** Everyone, if there is none. */
  userId?: string | undefined;
  start: number;
  length: number;
}

export interface Sticker {
  id: number;
  category: number;
  type: number;
}

/** Pictures that were sent together. */
export interface Album {
  id: string;
  /** From 0. */
  place: number;
  count: number;
}

export type Content =
  | { kind: "text"; text: string; styles: Style[] }
  | { kind: "photo"; url: string; thumb: string; caption: string; width: number; height: number; album?: Album }
  | ({ kind: "sticker"; url: string } & { sticker: Sticker })
  /** `checksum` is an MD5, and empty if it did not come along. */
  | { kind: "file"; url: string; name: string; size: number; checksum: string }
  /** `durationMs` is 0 if the service does not say it, which it often does not. */
  | { kind: "voice"; url: string; durationMs: number; size: number }
  | { kind: "video"; url: string; thumb: string; caption: string; width: number; height: number; durationMs: number; size: number }
  | { kind: "gif"; url: string; thumb: string; width: number; height: number }
  | { kind: "link"; url: string; text: string; title: string; description: string; thumb: string }
  /** `globalId` stands for a person in encrypted conversations; `profile.personBehind` tells who it is. */
  | { kind: "contact"; name: string; userId?: string; globalId?: string; url: string; thumb: string }
  | { kind: "location"; latitude: number; longitude: number; name: string }
  | { kind: "reminder"; title: string; startsAt: number }
  | { kind: "poll"; pollId: number; question: string }
  /** A call that is over. `outcome` is as we see it. */
  | { kind: "call"; outgoing: boolean; video: boolean; outcome: "took" | "missed" | "busy" | "unanswered" | "declined" | "cancelled"; durationMs: number }
  | { kind: "bank-card"; url: string }
  /** Words of the service itself, such as that a reminder was changed. */
  | { kind: "notice"; text: string }
  /** `sealed`: only its devices can read it, and this one could not. `vanished`: it was allowed to be read once. */
  | { kind: "unsupported"; why: "sealed" | "vanished" | "unknown" };

export type ContentKind = Content["kind"];
export type ContentOf<Kind extends ContentKind> = Extract<Content, { kind: Kind }>;

/** The message that is being answered. */
export interface Quote {
  /** Of the original. One of the two ids may be empty, but not both. */
  id: string;
  clientId: string;
  senderId: string;
  senderName: string;
  text: string;
  kind: ContentKind;
}

export interface Message {
  id: string;
  /** The number that whoever sent it gave to it. */
  clientId: string;
  thread: Thread;
  senderId: string;
  senderName: string;
  /** Sent by this account, on this device or another one. */
  outgoing: boolean;
  /** In ms since 1970. */
  timestamp: number;
  /** For so many ms it is there, or 0 for ever. */
  lifetimeMs: number;
  content: Content;
  quote?: Quote;
  mentions: Mention[];
  /** It was sealed on its way, and only the devices of two people could read it. */
  encrypted: boolean;
  /** As the service sent it. */
  raw: unknown;
}

/** Enough of a message to do something with it. */
export type MessageRef = Pick<Message, "id" | "clientId" | "thread" | "senderId"> & Partial<Message>;

export interface Recall {
  thread: Thread;
  /** Of the message that is gone. One of the two may be empty. */
  id: string;
  clientId: string;
  /** Who took it back. */
  byId: string;
  timestamp: number;
}

export interface Deletion {
  thread: Thread;
  /** Deleted on another device of ours. The other side still has them. */
  messages: { id: string; clientId: string; senderId: string }[];
  /** All of the conversation up to there. */
  whole: boolean;
}

export interface Reaction {
  thread: Thread;
  /** Of the message. */
  messageId: string;
  senderId: string;
  /** One of {@link REACTIONS}, or another one of the service. Empty if all of them were taken back. */
  icon: string;
  timestamp: number;
}

export interface Receipt {
  thread: Thread;
  /** Everything up to this message. It may be empty if only the time is known. */
  messageId: string;
  timestamp: number;
  /** Who, in groups. */
  userIds: string[];
}

export interface Typing {
  thread: Thread;
  userId: string;
}

/** Something was done, here or elsewhere. `data` is what the service says about it. */
export interface Control {
  type: string;
  act: string;
  data: any;
  /** Whatever stands beside those. */
  raw: any;
}

export interface GroupChange {
  /** Such as `join`, `leave`, `remove_member`, `block_member`, `add_admin`, `remove_admin`, `update`, `update_avatar`, `update_setting`, `new_link`. */
  act: string;
  groupId: string;
  /** Who did it, or empty. */
  byId: string;
  people: { id: string; name: string }[];
  /** The name of the group. */
  name: string;
  timestamp: number;
  data: any;
}

/** The icons of the official client. */
export const REACTIONS = { heart: "/-heart", like: "/-strong", haha: ":>", wow: ":o", cry: ":-((", angry: ":-h" } as const;
