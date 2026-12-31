/** Reads what comes in frames and in the latest messages: see docs/protocol/messages.md. Entries that make no sense are left out. */

import { type Loose, firstText, idOf, isTrue, listOf, numberOf, parseJson, textOf, unfold } from "../json.ts";
import type { Control, Deletion, GroupChange, Message, Reaction, Recall, Receipt, Thread, Typing } from "../model.ts";
import { readContent, readMentions, readQuote } from "./content.ts";

export type Entry =
  | { is: "message"; message: Message }
  | { is: "recall"; recall: Recall }
  | { is: "deletion"; deletion: Deletion };

export function readEntries(data: Loose, ownId: string): Entry[] {
  const list = (name: string, type: Thread["type"]) => listOf(data?.[name]).flatMap((entry) => readEntry(entry, type, ownId));
  return [...list("msgs", "user"), ...list("groupMsgs", "group")];
}

function readEntry(entry: Loose, type: Thread["type"], ownId: string): Entry[] {
  if (entry?.msgType === "chat.delete") return readDeletion(entry, type, ownId);
  const id = idOf(entry?.msgId);
  const timestamp = numberOf(entry?.ts);
  // Without a sender nobody can tell whose message it is.
  if (!id || timestamp === undefined || (entry.uidFrom ?? null) === null) return [];
  // The service itself sends what happens to a poll, and says inside who did it.
  const inside = entry.msgType === "group.poll" ? idOf(unfold(unfold(entry.content)?.params)?.uid) : undefined;
  const senderId = (inside && /^\d+$/.test(inside) ? inside : undefined) ?? idOf(entry.uidFrom) ?? ownId;
  const outgoing = senderId === ownId;
  const threadId = type === "user" && !outgoing ? senderId : idOf(entry.idTo);
  if (!threadId) return [];
  const thread: Thread = { type, id: threadId };
  if (entry.msgType === "chat.undo" || entry.msgType === "chat.delete.everyone") {
    const content = unfold(entry.content);
    const first = (...names: string[]) => names.map((name) => idOf(content?.[name])).find((id) => id !== undefined) ?? "";
    const recall = {
      thread,
      id: first("globalMsgId", "msgId", "realMsgId", "undoMsgId", "srcMsgId"),
      clientId: first("cliMsgId", "clientId"),
      byId: senderId,
      timestamp,
    };
    return recall.id || recall.clientId ? [{ is: "recall", recall }] : [];
  }
  const quote = readQuote(entry.quote);
  const message: Message = {
    id,
    clientId: idOf(entry.cliMsgId) ?? "",
    thread,
    senderId,
    senderName: textOf(entry.dName) ?? "",
    outgoing,
    timestamp,
    lifetimeMs: Math.max(0, numberOf(entry.ttl) ?? 0),
    content: readContent(entry),
    ...(quote && { quote }),
    mentions: readMentions(entry.mentions),
    encrypted: false,
    raw: entry,
  };
  return [{ is: "message", message }];
}

/** With `actionType` 1 a message was deleted for everyone, which is the same as a recall. Otherwise only for us. */
function readDeletion(entry: Loose, type: Thread["type"], ownId: string): Entry[] {
  const found: Entry[] = [];
  for (const one of listOf(unfold(entry.content))) {
    const senderId = idOf(one?.uidFrom) ?? ownId;
    const threadId = type === "user" && senderId !== ownId ? senderId : idOf(one?.uidTo);
    if (!threadId) continue;
    const thread: Thread = { type, id: threadId };
    const [id, clientId] = [idOf(one.globalDelMsgId) ?? "", idOf(one.clientDelMsgId) ?? ""];
    const kind = numberOf(one.type);
    const isSingle = kind === 1 || kind === 3;
    if (isSingle && numberOf(one.actionType) === 1) {
      if (id || clientId) found.push({ is: "recall", recall: { thread, id, clientId, byId: idOf(entry.uidFrom) ?? ownId, timestamp: numberOf(entry.ts) ?? Date.now() } });
    } else {
      found.push({ is: "deletion", deletion: { thread, messages: [{ id, clientId, senderId }], whole: !isSingle } });
    }
  }
  return found;
}

/** The server's codes for icons and their numbers. One of them ends with a space on the wire, but nowhere else. */
export const REACTION_CODES: [icon: string, number: number][] = [["/-heart", 5], ["/-strong", 3], [":>", 0], [":o", 32], [":-(( ", 2], [":-h", 20]];

export function readReactions(data: Loose, ownId: string): Reaction[] {
  const list = (name: string, type: Thread["type"]) =>
    listOf(data?.[name]).flatMap((entry): Reaction[] => {
      const content = unfold(entry?.content);
      const senderId = idOf(entry?.uidFrom) ?? ownId;
      const threadId = type === "user" && senderId !== ownId ? senderId : idOf(entry?.idTo);
      const number = numberOf(content?.rType);
      const timestamp = numberOf(entry?.ts);
      if (!threadId || number === undefined || timestamp === undefined) return [];
      const icon = typeof content.rIcon === "string" ? content.rIcon.trimEnd() : "";
      const named = icon || (number === -1 ? "" : REACTION_CODES.find(([, other]) => other === number)?.[0].trimEnd());
      if (named === undefined) return [];
      return listOf(content.rMsg).flatMap((target) => {
        const messageId = idOf(target?.gMsgID);
        return messageId ? [{ thread: { type, id: threadId }, messageId, senderId, icon: named, timestamp }] : [];
      });
    });
  return [...list("reacts", "user"), ...list("reactGroups", "group")];
}

export interface Receipts {
  delivered: Receipt[];
  seen: Receipt[];
  /** What we have read on another device. */
  read: Receipt[];
}

export function readReceipts(cmd: number, sub: number, data: Loose, ownId: string): Receipts {
  const found: Receipts = { delivered: [], seen: [], read: [] };
  const listed = (entry: Loose, name: string) => listOf(entry[name]).map(idOf).filter((uid): uid is string => uid !== undefined && uid !== ownId);
  const person = (entry: Loose) =>
    [entry.uidFrom, entry.idTo].map(idOf).find((uid) => uid && uid !== ownId) ?? listed(entry, "deliveredUids")[0] ?? listed(entry, "seenUids")[0];
  const groupOf = (entry: Loose) => idOf(entry.groupId) ?? idOf(entry.grid);
  const add = (to: Receipt[], thread: Thread, entry: Loose, userIds: string[]) => {
    const messageId = idOf(entry.realMsgId) ?? idOf(entry.lastMsgId) ?? idOf(entry.msgId) ?? "";
    const timestamp = numberOf(entry.ts) ?? 0;
    if (messageId || timestamp) to.push({ thread, messageId, timestamp, userIds });
  };
  for (const [name, isSeenList] of [["delivereds", false], ["seens", true], ["groupSeens", true]] as const) {
    for (const folded of listOf(data?.[name])) {
      const entry = unfold(folded) ?? {};
      const [seenBy, deliveredTo, groupId] = [listed(entry, "seenUids"), listed(entry, "deliveredUids"), groupOf(entry)];
      if (groupId) {
        const thread: Thread = { type: "group", id: groupId };
        if (seenBy.length > 0) add(found.seen, thread, entry, seenBy);
        else if (!isSeenList && deliveredTo.length > 0) add(found.delivered, thread, entry, deliveredTo);
        continue;
      }
      const other = person(entry);
      if (!other) continue;
      // With this sub-command the first list tells what was seen, too.
      const wasSeen = isSeenList || (cmd === 502 && sub === 2) || (numberOf(entry.seen) ?? 0) > 0 || seenBy.length > 0;
      add(wasSeen ? found.seen : found.delivered, { type: "user", id: other }, entry, [other]);
    }
  }
  for (const folded of listOf(data?.clearUnreads)) {
    const entry = unfold(folded) ?? {};
    const groupId = groupOf(entry) ?? (isTrue(entry.isGroup) ? idOf(entry.idTo) : undefined);
    const other = groupId ?? person(entry);
    if (other) add(found.read, { type: groupId ? "group" : "user", id: other }, entry, []);
  }
  return found;
}

export function readTyping(data: Loose, ownId: string): Typing[] {
  return listOf(data?.actions).flatMap((action) => {
    if (action?.act_type !== "typing") return [];
    let who = unfold(action.data);
    // The service leaves out the braces.
    if (typeof who === "string") {
      try {
        who = parseJson(`{${who}}`);
      } catch {
        return [];
      }
    }
    const userId = idOf(who?.uid);
    const groupId = idOf(who?.gid);
    if (!userId || userId === ownId) return [];
    return [{ thread: groupId ? { type: "group" as const, id: groupId } : { type: "user" as const, id: userId }, userId }];
  });
}

export function readControls(data: Loose): Control[] {
  return listOf(data?.controls).flatMap((control) => {
    const content = unfold(control?.content);
    if (typeof content !== "object" || content === null) return [];
    return [{ type: String(content.act_type ?? ""), act: String(content.act ?? ""), data: unfold(content.data), raw: content }];
  });
}

export function readGroupChange({ act, data }: Control): GroupChange | undefined {
  const groupId = idOf(data?.groupId) ?? idOf(data?.group_id) ?? idOf(data?.grid);
  if (!groupId) return undefined;
  const people = listOf(data.updateMembers).flatMap((one) => {
    const id = idOf(one?.id);
    return id ? [{ id, name: firstText(one, "dName") ?? "" }] : [];
  });
  return { act, groupId, byId: idOf(data.sourceId) ?? "", people, name: firstText(data, "groupName") ?? "", timestamp: numberOf(data.time) ?? 0, data };
}
