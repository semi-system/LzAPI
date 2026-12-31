import { type Core, ask, check, named } from "../core.ts";
import { ZaloError, invalid } from "../errors.ts";
import { type Loose, idOf, isTrue, listOf, numberOf, textOf, unfold } from "../json.ts";
import type { MessageRef, Quote, Thread } from "../model.ts";
import { kindNumber, readQuote } from "../realtime/content.ts";
import { wordsOf } from "./messages.ts";

/** What stands on a board, as the service counts it in two ways. */
const TOPIC = { note: 0, message: 2, poll: 3 } as const;
const NOTES = 1;
const POLLS = 3;
/** Answers instead of an empty list. */
const NOTHING = -1;
const NEVER_PINNED = 265;
/** How they look on phones. */
const PLAIN = -16_777_216;
const REMINDER = -16_245_706;
const REPEATS = ["never", "daily", "weekly", "monthly"] as const;

export type Repeat = (typeof REPEATS)[number];

export interface PollOption {
  id: number;
  text: string;
  votes: number;
  /** We have chosen it. */
  isOurs: boolean;
  voterIds: string[];
}

export interface PollRules {
  /** More than one answer may be chosen. */
  several?: boolean;
  /** Everybody may add answers. */
  extendable?: boolean;
  anonymous?: boolean;
  /** What others chose is only shown to those who have voted. */
  hidden?: boolean;
  /** In ms, or never. */
  closesAt?: number;
}

export interface Poll extends Required<PollRules> {
  id: number;
  question: string;
  options: PollOption[];
  voters: number;
  isClosed: boolean;
  creatorId: string;
  createdAt: number;
}

export interface Note {
  id: string;
  text: string;
  creatorId: string;
  createdAt: number;
}

export interface Reminder {
  id: string;
  title: string;
  startsAt: number;
  repeat: Repeat;
  creatorId: string;
  /** In groups: how many come, how many do not, and what we said. */
  yes: number;
  no: number;
  answer: boolean | undefined;
}

export interface Pin {
  id: string;
  kind: keyof typeof TOPIC;
  /** The words that are shown. */
  title: string;
  /** Of a message. */
  message?: Quote;
  creatorId: string;
  createdAt: number;
}

export class Boards {
  readonly #core: Core;

  constructor(core: Core) {
    this.#core = core;
  }

  /** The latest polls and notes of a group. */
  async list(group: string, page = 1): Promise<{ polls: Poll[]; notes: Note[] }> {
    const data = await unlessEmpty(ask(this.#core, "board.list", { group_id: group, board_type: 0, page, count: 50, last_id: 0, last_type: 0 }), NOTHING);
    const items = listOf(data?.items).map((item) => ({ type: numberOf(item?.boardType), about: unfold(item?.data) }));
    return {
      polls: items.flatMap(({ type, about }) => (type === POLLS ? (readPoll(about) ?? []) : [])),
      notes: items.flatMap(({ type, about }) => (type === NOTES ? (readNote(about) ?? []) : [])),
    };
  }

  /** The group gets it as a message. */
  async createPoll(group: string, question: string, options: string[], rules: PollRules = {}): Promise<Poll> {
    const answers = options.map((option) => option.trim());
    if (!question.trim() || answers.length < 2 || answers.includes("") || new Set(answers).size < answers.length) {
      throw invalid("a poll wants a question and at least two different answers");
    }
    const answer = await ask(this.#core, "poll.create", {
      group_id: group, question: question.trim(), options: answers, expired_time: rules.closesAt ?? 0, pinAct: false,
      allow_multi_choices: rules.several ?? false, allow_add_new_option: rules.extendable ?? false,
      is_hide_vote_preview: rules.hidden ?? false, is_anonymous: rules.anonymous ?? false, poll_type: 0, src: 1,
    });
    return readPoll(answer) ?? fail("the service did not say which poll it is");
  }

  async poll(id: number): Promise<Poll> {
    return readPoll(await ask(this.#core, "poll.detail", { poll_id: id })) ?? fail("there is no such poll");
  }

  /** Chooses exactly these answers, or none. */
  async vote(poll: number, optionIds: number[]): Promise<void> {
    await ask(this.#core, "poll.vote", { poll_id: poll, option_ids: optionIds });
  }

  /** Adds answers to a poll that allows it. `chosen` are the ones that we have chosen so far. */
  async addOptions(poll: number, texts: string[], chosen: number[] = []): Promise<void> {
    const options = texts.map((text) => ({ voted: false, content: text.trim() }));
    if (options.length === 0 || options.some(({ content }) => !content)) throw invalid("an answer wants words");
    await ask(this.#core, "poll.option.add", { poll_id: poll, new_options: JSON.stringify(options), voted_option_ids: chosen });
  }

  /** Nobody can choose anything afterwards. */
  async closePoll(poll: number): Promise<void> {
    await ask(this.#core, "poll.end", { poll_id: poll });
  }

  /** Shows a poll at the end of its conversation again. */
  async sharePoll(poll: number): Promise<void> {
    await ask(this.#core, "poll.share", { poll_id: poll });
  }

  async createNote(group: string, text: string, options: { pin?: boolean } = {}): Promise<Note> {
    const topic = this.#topic(text, -1, "never", PLAIN, "");
    return readNote(await ask(this.#core, "board.topic.createv2", { ...topic, grid: group, src: 1, pinAct: options.pin ? 1 : 0 })) ?? fail("the service did not say which note it is");
  }

  async changeNote(group: string, note: string, text: string): Promise<void> {
    await ask(this.#core, "board.topic.updatev2", { ...this.#topic(text, -1, "never", PLAIN, ""), grid: group, topicId: note, pinAct: 2 });
  }

  /** Removes a note, or what was pinned once. */
  async removeNote(group: string, note: string): Promise<void> {
    await ask(this.#core, "board.topic.remove", { grid: group, topicId: note });
  }

  #topic(title: string, startTime: number, repeat: Repeat, color: number, emoji: string) {
    if (!title.trim()) throw invalid("there is nothing written");
    return { type: 0, color, emoji, startTime, duration: -1, params: JSON.stringify({ title: title.trim() }), repeat: REPEATS.indexOf(repeat) };
  }

  /** The next one first. */
  async reminders(thread: Thread): Promise<Reminder[]> {
    check(thread);
    const isGroup = thread.type === "group";
    const objectData = JSON.stringify({ [isGroup ? "group_id" : "uid"]: thread.id, board_type: 1, page: 1, count: 20, last_id: 0, last_type: 0 });
    const data = await unlessEmpty(ask(this.#core, isGroup ? "board.listReminder" : "board.oneone.list", { objectData }), NOTHING);
    const list = [data, data?.items, data?.reminders].find(Array.isArray) ?? [];
    return list.flatMap((entry: Loose) => readReminder(entry, this.#core.session.uid) ?? []).sort((a: Reminder, b: Reminder) => a.startsAt - b.startsAt);
  }

  /** Everyone in the conversation hears of it. */
  async createReminder(thread: Thread, title: string, startsAt: number, repeat: Repeat = "never"): Promise<Reminder> {
    check(thread);
    const topic = this.#topic(title, startsAt, repeat, REMINDER, "⏰");
    const answer =
      thread.type === "group"
        ? await ask(this.#core, "board.topic.createv2", { ...topic, grid: thread.id, src: 1, pinAct: 0 })
        : await ask(this.#core, "board.oneone.create", {
            objectData: JSON.stringify({ ...topic, params: { title: title.trim() }, toUid: thread.id, needPin: false, creatorUid: this.#core.session.uid, src: 1 }),
          });
    return readReminder(answer, this.#core.session.uid) ?? fail("the service did not say which reminder it is");
  }

  async changeReminder(thread: Thread, old: Reminder, change: { title?: string; startsAt?: number; repeat?: Repeat }): Promise<void> {
    check(thread);
    const title = change.title ?? old.title;
    const topic = this.#topic(title, change.startsAt ?? old.startsAt, change.repeat ?? old.repeat, REMINDER, "⏰");
    if (thread.type === "group") await ask(this.#core, "board.topic.updatev2", { ...topic, grid: thread.id, topicId: old.id, pinAct: 2 });
    else {
      const about = { ...topic, params: { title: title.trim() }, toUid: thread.id, needPin: false, creatorUid: old.creatorId, reminderId: old.id };
      await ask(this.#core, "board.oneone.update", { objectData: JSON.stringify(about) });
    }
  }

  async removeReminder(thread: Thread, reminder: string): Promise<void> {
    check(thread);
    if (thread.type === "group") await this.removeNote(thread.id, reminder);
    else await ask(this.#core, "board.oneone.remove", { uid: thread.id, reminderId: reminder });
  }

  /** Tells a group whether we come. */
  async answerReminder(group: string, reminder: string, comes: boolean): Promise<void> {
    await ask(this.#core, "board.topic.updateEventResponse", { grid: group, type: comes ? 1 : 2, eventId: reminder });
  }

  /** The ids of those in a group who come, and of those who do not. */
  async reminderAnswers(reminder: string): Promise<{ yes: string[]; no: string[] }> {
    const data = await ask(this.#core, "board.topic.listResponseEvent", { eventId: reminder });
    const ids = (list: Loose) => listOf(list).flatMap((one) => idOf(one) ?? []);
    return { yes: ids(data?.acceptMember), no: ids(data?.rejectMember) };
  }

  /** What everyone in a conversation keeps in sight, in the order of the service. */
  async pins(thread: Thread): Promise<Pin[]> {
    return (await this.#pins(thread)).pins;
  }

  /** `version` is the state of the list, which a change has to name. */
  async #pins(thread: Thread): Promise<{ pins: Pin[]; version: number }> {
    check(thread);
    const data = await unlessEmpty(
      thread.type === "group" ? ask(this.#core, "board.pin.list", { groupId: thread.id, boardVersion: 0 }) : ask(this.#core, "friendboard.list", { conversationId: thread.id, version: 0 }),
      NEVER_PINNED,
    );
    return { pins: listOf(data?.items ?? data?.data).flatMap((entry) => readPin(entry) ?? []), version: numberOf(data?.boardVersion) ?? numberOf(data?.version) ?? 0 };
  }

  /** Everyone in the conversation sees it. The service refuses more than a few. */
  async pin(message: MessageRef, title = wordsOf(message.content)): Promise<void> {
    named(message);
    const { thread } = message;
    const params = JSON.stringify({
      client_msg_id: message.clientId, global_msg_id: message.id, msg_type: kindNumber(message.content?.kind ?? "text"),
      senderName: message.senderName ?? "", senderUid: message.senderId, title: [...title.trim()].slice(0, 200).join(""),
    });
    const topic = { type: TOPIC.message, color: PLAIN, emoji: "", startTime: -1, duration: -1, repeat: 0, pinAct: 1, params };
    if (thread.type === "group") await ask(this.#core, "board.topic.createv2", { ...topic, src: 1, grid: thread.id });
    else await ask(this.#core, "friendboard.create", { conversationId: thread.id, topic: { ...topic, src: -1 }, version: (await this.#pins(thread)).version });
  }

  /** Pins a note or a poll of a group. `item` is its id on the board. */
  async pinItem(group: string, kind: "note" | "poll", item: string): Promise<void> {
    await ask(this.#core, "board.pinv2", { grid: group, topicId: item, type: TOPIC[kind] });
  }

  async unpin(thread: Thread, pin: string): Promise<void> {
    const { pins, version } = await this.#pins(thread);
    const topicType = TOPIC[pins.find(({ id }) => id === pin)?.kind ?? "message"];
    const topic = { topicId: pin, topicType };
    if (thread.type === "user") await ask(this.#core, "friendboard.multi_unpin", { conversationId: thread.id, topics: [topic], version });
    else if (topicType === TOPIC.message) await ask(this.#core, "board.multi_unpin", { grid: thread.id, topics: [topic], boardVersion: version });
    else await ask(this.#core, "board.unpinv2", { grid: thread.id, topic, boardVersion: version });
  }

  /** Puts one of the pins of a group before all others. */
  async pinFirst(group: string, pin: string): Promise<void> {
    const { pins, version } = await this.#pins({ type: "group", id: group });
    const first = pins.find(({ id }) => id === pin);
    if (!first) throw invalid("this is not pinned there");
    // All of them have to be named.
    const topics = [first, ...pins.filter((other) => other !== first)].map(({ id, kind }) => ({ topicId: id, topicType: TOPIC[kind] }));
    await ask(this.#core, "board.pin.update", { groupId: group, topics, boardVersion: version });
  }
}

async function unlessEmpty(answer: Promise<Loose>, code: number): Promise<Loose> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof ZaloError && error.serverCode === code) return undefined;
    throw error;
  }
}

function fail(what: string): never {
  throw new ZaloError("protocol", what);
}

function readPoll(about: Loose): Poll | undefined {
  const id = numberOf(about?.poll_id);
  const question = textOf(about?.question);
  if (id === undefined || !question) return undefined;
  return {
    id,
    question,
    options: listOf(about.options).map((option) => ({
      id: numberOf(option?.option_id) ?? 0,
      text: textOf(option?.content) ?? "",
      votes: numberOf(option?.votes) ?? 0,
      isOurs: isTrue(option?.voted),
      voterIds: listOf(option?.voters).flatMap((one) => idOf(one) ?? []),
    })),
    voters: numberOf(about.num_vote) ?? 0,
    several: isTrue(about.allow_multi_choices),
    extendable: isTrue(about.allow_add_new_option),
    anonymous: isTrue(about.is_anonymous),
    hidden: isTrue(about.is_hide_vote_preview),
    closesAt: Math.max(0, numberOf(about.expired_time) ?? 0),
    isClosed: isTrue(about.closed),
    creatorId: idOf(about.creator) ?? "",
    createdAt: numberOf(about.created_time) ?? 0,
  };
}

function readNote(about: Loose): Note | undefined {
  const id = idOf(about?.id);
  const text = textOf(unfold(about?.params)?.title);
  // Reminders are on the same board, and have a time.
  if (!id || !text || (numberOf(about.startTime) ?? 0) > 0) return undefined;
  return { id, text, creatorId: idOf(about.creatorId) ?? "", createdAt: numberOf(about.createTime) ?? 0 };
}

function readReminder(entry: Loose, ownId: string): Reminder | undefined {
  // Of groups they are topics among others, wrapped once more.
  const about = entry?.data ? unfold(entry.data) : entry;
  const id = idOf(about?.reminderId) ?? idOf(about?.id);
  const title = textOf(unfold(about?.params)?.title);
  const startsAt = numberOf(about?.startTime) ?? 0;
  if (!id || !title || startsAt <= 0) return undefined;
  const answer = numberOf(about.responseMem?.myResp);
  return {
    id,
    title,
    startsAt,
    repeat: REPEATS[numberOf(about.repeat) ?? 0] ?? "never",
    creatorId: idOf(about.creatorUid) ?? idOf(about.creatorId) ?? ownId,
    yes: numberOf(about.responseMem?.acceptMember) ?? 0,
    no: numberOf(about.responseMem?.rejectMember) ?? 0,
    answer: answer === 1 ? true : answer === 2 ? false : undefined,
  };
}

function readPin(entry: Loose): Pin | undefined {
  const about = unfold(entry?.params);
  const id = idOf(entry?.id);
  const kind = (Object.keys(TOPIC) as Pin["kind"][]).find((name) => TOPIC[name] === numberOf(entry?.type));
  const title = textOf(about?.title) ?? "";
  const message = readQuote({
    globalMsgId: about?.global_msg_id, cliMsgId: about?.client_msg_id, ownerId: about?.senderUid, fromD: about?.senderName, msg: title, cliMsgType: about?.msg_type,
  });
  if (!id || !kind) return undefined;
  return { id, kind, title, ...(kind === "message" && message && { message }), creatorId: idOf(entry.creatorId) ?? "", createdAt: numberOf(entry.createTime) ?? 0 };
}
