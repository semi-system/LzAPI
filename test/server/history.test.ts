import assert from "node:assert/strict";
import { test } from "node:test";
import { type HistoryOptions, type Message, type Zalo, type ZaloError, group, user } from "../../src/index.ts";
import { signedIn } from "./client.ts";

const WRITTEN = [
  ["8", "8", 1_700_000_000_000, "một"],
  ["8", "7", 1_700_000_001_000, "hai"],
  ["90", "10", 1_700_000_002_000, "trong nhóm"],
];
const SOON = { answer: 3000, batch: 3000, silence: 200, packing: 3000 };

async function all(zalo: Zalo, options: HistoryOptions = {}) {
  const messages: Message[] = [];
  const steps: string[] = [];
  for await (const some of zalo.history.fetch({ patience: SOON, onStep: ({ step }) => steps.push(step), ...options })) messages.push(...some);
  return { messages, steps };
}

const brief = (messages: Message[]) => messages.map(({ thread, senderId, content, outgoing }) => [thread.type, thread.id, senderId, content.kind === "text" && content.text, outgoing]);
const EXPECTED = [["user", "8", "8", "một", false], ["user", "8", "7", "hai", true], ["group", "90", "10", "trong nhóm", false]];
const fails = (code: string) => (error: ZaloError) => error.code === code;

test("older messages from a phone", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("set_phone", "7", "yes", WRITTEN);
  const { messages, steps } = await all(zalo);
  assert.deepEqual(brief(messages), EXPECTED);
  assert.deepEqual(steps, ["calling", "asking", "receiving", "receiving"]);
  await server.do("set_phone", "7", "asleep", WRITTEN);
  assert.equal((await all(zalo)).messages.length, 3);
});

test("older messages from a phone with Android", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("set_phone", "7", "android", WRITTEN);
  const { messages } = await all(zalo);
  assert.deepEqual(brief(messages), EXPECTED);
  // The phone always sees the same computer.
  const { archiveKey } = zalo.exportSession();
  assert.equal((await all(zalo)).messages.length, 3);
  assert.equal(zalo.exportSession().archiveKey, archiveKey);
});

test("a phone that does not want to", async (context) => {
  const { server, zalo } = await signedIn(context);
  for (const [says, code] of [["no", "cancelled"], ["busy", "rejected"], ["damaged", "protocol"], ["android_no", "cancelled"]] as const) {
    await server.do("set_phone", "7", says, WRITTEN);
    await assert.rejects(all(zalo), fails(code), says);
  }
  await server.do("set_phone", "7", "asking", WRITTEN);
  await assert.rejects(all(zalo, { patience: { ...SOON, answer: 300 } }), fails("no-reply"));
  const given = AbortSignal.timeout(100);
  await assert.rejects(all(zalo, { signal: given }), fails("cancelled"));
});

test("a backup for the phone", async (context) => {
  const { server, zalo } = await signedIn(context);
  const say = (thread: Message["thread"], senderId: string, content: Message["content"], timestamp: number): Message => ({
    id: String(timestamp), clientId: String(timestamp), thread, senderId, senderName: "", outgoing: senderId === "7", timestamp, lifetimeMs: 0, content, mentions: [], encrypted: false, raw: null,
  });
  const messages = [
    say(user("8"), "8", { kind: "text", text: "chào", styles: [] }, 1_700_000_000_001),
    say(user("8"), "7", { kind: "poll", pollId: 1, question: "?" }, 1_700_000_000_002),
    say(group("90"), "7", { kind: "text", text: "nhóm", styles: [] }, 1_700_000_000_003),
  ];
  assert.deepEqual(await zalo.history.backup(messages), { messages: 2, conversations: 2, leftOut: 1 });
  const restored = await server.do("restored", "7");
  assert.deepEqual(restored.map(([, , when, words]: [string, string, number, string]) => [when, words]), [[1_700_000_000_001, "chào"], [1_700_000_000_003, "nhóm"]]);
  await assert.rejects(zalo.history.backup([]), fails("invalid"));
  await server.do("refuse_backups", "7");
  await assert.rejects(zalo.history.backup(messages), fails("rejected"));
});
