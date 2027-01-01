/** Every sample of the contract, through the code that sends requests and reads answers. */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { type IncomingMessage, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { ENDPOINTS } from "../src/contract/endpoints.ts";
import { SessionKey } from "../src/crypto/request.ts";
import { type EndpointName, type Message, type SavedSession, Zalo, type ZaloError, group, user } from "../src/index.ts";
import { type Loose, parseJson } from "../src/json.ts";
import { readContent } from "../src/realtime/content.ts";
import { readControls, readEntries, readReactions, readReceipts, readTyping } from "../src/realtime/parse.ts";
import { TEST_SERVER } from "../src/zalo.ts";

const KEY = "AAECAwQFBgcICQoLDA0ODw==";
const UID = "100000000000000067";

interface Sample {
  request: { method: string; service: string; path: string; params: Loose };
  response?: Loose;
  received?: Loose;
}
const read = (path: string) => parseJson(readFileSync(new URL(`../contract/${path}`, import.meta.url))) as Sample;
const samples = new Map<EndpointName, Sample>();
for (const root of ["http", "client"]) {
  for (const service of readdirSync(new URL(`../contract/${root}`, import.meta.url))) {
    for (const file of readdirSync(new URL(`../contract/${root}/${service}`, import.meta.url))) {
      const name = file.slice(0, -5) as EndpointName;
      if (name in ENDPOINTS) samples.set(name, read(`${root}/${service}/${file}`));
    }
  }
}
const overrides = parseJson(readFileSync(new URL("../contract/overrides.json", import.meta.url)));

interface Heard {
  name: EndpointName;
  method: string;
  /** Decrypted. `undefined` if there were none. */
  params: string | undefined;
  /** Whether a file came along. */
  file: string | undefined;
}

/** A service that answers everything with the samples, and an account that talks to it. */
async function account(context: TestContext, answers: Record<string, Loose> = {}) {
  const key = new SessionKey(KEY);
  const heard: Heard[] = [];
  const names = new Map([...samples].map(([name, { request }]) => [`${request.method} ${request.path}`, name]));
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, "http://x");
    const body = await whole(request);
    const name = names.get(`${request.method} ${url.pathname}`);
    if (url.pathname === "/api/login/getLoginInfo") return void response.writeHead(500).end();
    assert.ok(name, `${request.method} ${url.pathname}`);
    assert.deepEqual([url.searchParams.get("zpw_ver"), url.searchParams.get("zpw_type"), request.headers.cookie], ["690", "23", "zpw_sek=x"]);
    const isForm = request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded");
    const inPart = /name="param"\r\n\r\n([^\r]+)/.exec(body)?.[1];
    const sealed = url.searchParams.get("params") ?? (isForm ? new URLSearchParams(body).get("params") : inPart);
    heard.push({ name, method: request.method!, params: sealed ? key.open(sealed).toString() : undefined, file: /name="(\w+)"; filename/.exec(body)?.[1] });
    const answer = answers[name];
    const data = name in answers ? (typeof answer === "function" ? answer(parseJson(heard.at(-1)!.params!)) : answer) : "response" in samples.get(name)! ? samples.get(name)!.response : {};
    response.end(JSON.stringify({ error_code: 0, data: key.seal(JSON.stringify({ error_code: 0, data })) }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  context.after(() => server.close());
  const services = Object.fromEntries([...new Set([...samples.values()].map(({ request }) => request.service))].map((service) => [service, [address]]));
  const saved: SavedSession = {
    version: 1, uid: UID, name: "A", notesId: undefined, key: KEY, cookies: "zpw_sek=x", device: { id: "device", firstLaunchMs: 1 },
    profile: { type: 23, version: 690, userAgent: "x", computerName: "PC" }, auth: address, sockets: ["ws://127.0.0.1:1/"], services, cursors: {}, known: [],
  };
  // `resume` asks for the details of the session, which this service does not have.
  const zalo = await resumeWithout(saved, { [TEST_SERVER]: address } as object);
  context.after(() => zalo.disconnect());
  return { zalo, heard };
}

async function resumeWithout(saved: SavedSession, options: object): Promise<Zalo> {
  const { refresh } = Zalo.prototype;
  Zalo.prototype.refresh = async () => undefined;
  try {
    return await Zalo.resume(saved, options);
  } finally {
    Zalo.prototype.refresh = refresh;
  }
}

async function whole(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts).toString("latin1");
}

/** Like the sample: no field that it does not know, none missing, and the same kinds of values. */
function hasForm(sent: Loose, sample: Loose, place: string, optional: (field: string) => boolean): void {
  if (sample === null || sent === null || sample === undefined) return;
  if (Array.isArray(sample)) {
    assert.ok(Array.isArray(sent), `${place} is no list`);
    if (sample.length > 0) sent.forEach((entry, at) => hasForm(entry, sample[0], `${place}.${at}`, () => false));
    return;
  }
  if (typeof sample !== "object") {
    // Bare numbers that are long come back as text here.
    const kind = (value: Loose) => (typeof value === "string" && /^\d{16,}$/.test(value) ? "id" : typeof value);
    const [is, wanted] = [kind(sent), kind(sample)];
    assert.ok(is === wanted || is === "id" || wanted === "id", `${place} is ${JSON.stringify(sent)} and not like ${JSON.stringify(sample)}`);
    return;
  }
  for (const field of Object.keys(sent)) assert.ok(field in sample || optional(field), `${place}.${field} is not in the sample`);
  for (const [field, value] of Object.entries(sample)) {
    if (field in sent) hasForm(sent[field], value, `${place}.${field}`, () => false);
    else assert.ok(optional(field), `${place}.${field} is missing`);
  }
}

test("every endpoint sends its sample and reads its answer", async (context) => {
  const { zalo, heard } = await account(context);
  for (const [name, { request, response }] of samples) {
    const endpoint = ENDPOINTS[name];
    const file = endpoint.file ? { name: "a.txt", bytes: Buffer.from("x") } : undefined;
    const answer = await zalo.call(name, (request.params ?? undefined) as any, file);
    const got = heard.at(-1)!;
    assert.equal(got.name, name);
    assert.equal(got.file, endpoint.file);
    if (request.params === null) assert.equal(got.params, endpoint.params === "empty" ? "" : undefined, name);
    else {
      // Also the longest numbers arrive as they stand in the sample.
      assert.deepEqual(parseJson(got.params!), { ...endpoint.defaults, ...request.params }, name);
      for (const [number] of JSON.stringify(request.params).matchAll(/(?<=[:[])\d+(?=[,}\]])/g)) assert.ok(got.params!.includes(number), name);
    }
    if (response !== undefined) assert.deepEqual(answer, response, name);
  }
  assert.equal(heard.length, Object.keys(ENDPOINTS).length);
});

test("long ids that were given as text go out as bare numbers", async (context) => {
  const { zalo, heard } = await account(context);
  await zalo.call("message.quote", { toid: "1", message: "a", qmsg: "b", qmsgCliId: "1700000000001", qmsgId: "7000000000001", qmsgOwner: "9007199254740993123", qmsgTs: 1, qmsgType: 1 });
  assert.match(heard[0]!.params!, /"qmsgOwner":9007199254740993123[,}]/);
  await assert.rejects(zalo.call("nothing.like.this" as EndpointName), (error: ZaloError) => error.code === "invalid");
  await assert.rejects(zalo.call("message.asyncfile.upload", {} as any), (error: ZaloError) => error.code === "invalid");
});

test("the functions send what the contract says", async (context) => {
  const { zalo, heard } = await account(context, {
    "convlabel.get": { labelData: "[]", version: 1 },
    "gid.encrypt": { data: {} },
    // Notes and reminders are made in the same way.
    "board.topic.createv2": (params: Loose) => ({ id: "5", creatorId: UID, ...params }),
    "board.pin.list": { items: [{ id: "5", type: 0, params: "{}" }], boardVersion: 1700000000123 },
  });
  const [person, all] = [user("1000000000000000012"), group("1000000000000000200")];
  const message: Message = {
    id: "1000000000482", clientId: "1700000000481", thread: person, senderId: UID, senderName: "x", outgoing: true, timestamp: 1700000000000, lifetimeMs: 0,
    content: { kind: "text", text: "a", styles: [] }, mentions: [], encrypted: false, raw: {},
  };
  const jpeg = Buffer.from("jpeg");
  const account_ = { bin: 970436, number: "0123456789", holder: "A" };
  const reply = { isOn: true, text: "a", startsAt: 1700000000000, endsAt: 1700000000000, recurrence: ["x"], scope: 0, userIds: ["1000000000000000012"] };
  const reminder = { id: "5", title: "a", startsAt: 1700000000000, repeat: "never", creatorId: UID, yes: 0, no: 0, answer: undefined } as const;
  const { messages, friends, groups, boards, conversations, profile, stickers, quickMessages, business } = zalo;
  const calls: (() => Promise<unknown>)[] = [
    ...[person, all].flatMap((thread) => [
      () => messages.send(thread, "a"),
      () => messages.send(thread, "a", { styles: [{ start: 0, length: 1, look: "b" }], quote: { ...message, thread }, mentions: [{ start: 0, length: 1 }] }),
      () => messages.sendSticker(thread, { id: 1, category: 2, type: 7 }),
      () => messages.sendGif(thread, { url: "https://x.zdn.vn/x.gif", thumb: "https://x.zdn.vn/x.png", width: 1, height: 1 }),
      () => messages.sendLink(thread, "https://example.com/news"),
      () => messages.sendContact(thread, { id: "1000000000000000012", name: "A" }),
      () => messages.forward({ ...message, content: { kind: "photo", url: "https://x.zdn.vn/x.jpg", thumb: "https://x.zdn.vn/x.jpg", caption: "", width: 1, height: 1 } }, thread),
      () => messages.forward({ ...message, content: { kind: "file", url: "https://x.zdn.vn/x", name: "a.txt", size: 1, checksum: "0".repeat(32) } }, thread),
      () => messages.recall({ ...message, thread }),
      () => messages.recallAll([{ ...message, thread }]),
      () => messages.delete([{ ...message, thread }]),
      () => messages.react({ ...message, thread }, "/-heart"),
      () => messages.markSeen({ ...message, thread }),
      () => messages.markDelivered({ ...message, thread }),
      () => messages.typing(thread),
      () => messages.status(thread, ["1000000000000000070"]),
      () => messages.translate(thread, "a", "vi"),
      () => messages.forwardToAll(message, [thread]),
      () => messages.markReactionsSeen(thread, [message.id]),
      () => boards.pin({ ...message, thread }),
      () => boards.unpin(thread, "5"),
      () => boards.reminders(thread),
      () => boards.createReminder(thread, "a", 1700000000000),
      () => boards.changeReminder(thread, reminder, { title: "b" }),
      () => boards.removeReminder(thread, "5"),
      () => conversations.pin(thread),
      () => conversations.mute(thread),
      () => conversations.mark(thread),
      () => conversations.mark(thread, false),
      () => conversations.hide(thread),
      () => conversations.setLifetime(thread, 1),
      () => conversations.putAside(thread),
      () => conversations.deleteAll(thread, message),
      () => business.sendBankCard(thread, account_),
    ]),
    () => messages.send(all, "@A a", { mentions: [{ userId: "1000004", start: 0, length: 2 }] }),
    () => messages.latest(),
    () => friends.list(), () => friends.profile("1000000000000000012"), () => friends.largeAvatar("1"), () => friends.findByPhone("0900000001"),
    () => friends.findByPhones(["0900000001"]), () => friends.findByUsername("abc"), () => friends.received(), () => friends.sent(), () => friends.request("1", "a"),
    () => zalo.media.sharedIn(all.id, "file", { from: "1" }), () => zalo.media.removeShared(all.id, { id: "1", kind: "file" }), () => friends.markRequestsRead(["1"]),
    () => friends.takeBack("1"), () => friends.accept("1"), () => friends.reject("1"), () => friends.remove("1"), () => friends.block("1"), () => friends.unblock("1"),
    () => friends.blocked(), () => friends.blockOfficial("1"), () => friends.blockOfficial("1", false), () => friends.hideFeed("1"), () => friends.rename("1", "a"),
    () => friends.rename("1", ""), () => friends.status("1"), () => friends.groupsWith("1"), () => friends.code("1000000000000000012"),
    () => friends.dismiss({ person: { id: "1" } as any, source: 1, kind: 1 }),
    () => groups.members({ ...({ memberIds: ["1"], deputyIds: [], ownerId: "" } as any) }), () => groups.create("a", ["1"]), () => groups.add(all.id, ["1"]),
    () => groups.remove(all.id, ["1"]), () => groups.block(all.id, ["1"]), () => groups.unblock(all.id, ["1"]), () => groups.blocked(all.id), () => groups.rename(all.id, "a"),
    () => groups.setAvatar(all.id, jpeg), () => groups.promote(all.id, ["1"]), () => groups.demote(all.id, ["1"]), () => groups.handOver(all.id, "1"), () => groups.leave(all.id),
    () => groups.dissolve(all.id), () => groups.upgradeToCommunity(all.id), () => groups.link(all.id), () => groups.openLink(all.id), () => groups.canBecomeCommunity(all.id), () => groups.addToAll("1", [all.id]), () => groups.removeFromAll("1", [all.id]), () => groups.closeLink(all.id),
    () => groups.lookAtLink("https://zalo.me/g/abc"), () => groups.join("https://zalo.me/g/abc"), () => groups.waiting(all.id), () => groups.review(all.id, ["1"], true),
    () => groups.invitations(), () => groups.acceptInvitation(all.id), () => groups.declineInvitation(all.id), () => groups.list(["1000000000000000197"]),
    () => groups.change("1000000000000000197", { joinApproval: true }),
    () => boards.list(all.id), () => boards.createPoll(all.id, "a", ["b", "c"]), () => boards.poll(1), () => boards.vote(1, [1]), () => boards.addOptions(1, ["a"], [1]),
    () => boards.closePoll(1), () => boards.sharePoll(1), () => boards.createNote(all.id, "a"), () => boards.changeNote(all.id, "5", "a"), () => boards.removeNote(all.id, "5"),
    () => boards.answerReminder(all.id, "5", true), () => boards.reminderAnswers("5"), () => boards.pinItem(all.id, "note", "5"), () => boards.pinFirst(all.id, "5"),
    () => conversations.pinned(), () => conversations.muted(), () => conversations.marked(), () => conversations.hidden(), () => conversations.setHiddenPin("1234"),
    () => conversations.forgetHiddenPin(), () => conversations.lifetimes(), () => conversations.createLabel("a"), () => conversations.setAside(),
    () => profile.me(), () => profile.change({ name: "a", birthday: "1990-02-01", gender: "male" }), () => profile.setAbout("a"), () => profile.setAvatar(jpeg), () => profile.avatars(),
    () => profile.reuseAvatar("1"), () => profile.deleteAvatar("10000000068"), () => profile.settings(), () => profile.setSetting("display_seen_status", 1), () => profile.tellOnline(),
    () => profile.tellAway(), () => profile.lastOnline("1"), () => profile.personBehind("a"), () => profile.globalIds(["1"]), () => profile.devices(), () => profile.isVerified(),
    () => profile.hasTwoBoxes(), () => profile.logOut(),
    () => stickers.ofPack(1), () => stickers.get(1), () => stickers.setOwn([1]), () => stickers.gifTopics(), () => stickers.search("a"), () => stickers.words(), () => stickers.forWord("a"), () => stickers.searchGifs("a"), () => stickers.searchGifs(),
    () => quickMessages.list(), () => quickMessages.create("a", "b"), () => quickMessages.change(1, "a", "b"), () => quickMessages.remove(1),
    () => business.autoReplies(), () => business.createAutoReply(reply), () => business.changeAutoReply({ ...reply, id: 1 }), () => business.removeAutoReply(1),
    () => business.useCatalogs(true), () => business.catalogs(), () => business.createCatalog("a"), () => business.changeCatalog("1", "a"), () => business.removeCatalog("1"),
    () => business.products("1"), () => business.product("1"), () => business.createProduct("1", { name: "a", photos: ["https://x.zdn.vn/x.jpg"] }),
    () => business.changeProduct("1", "2", { name: "a" }, 1700000000000), () => business.removeProducts("1", "2"), () => business.removeProducts("1", "2", "3"),
    () => business.uploadPhoto({ name: "a.jpg", bytes: jpeg }), () => business.banks(), () => business.bankAccounts(), () => business.addBankAccount(account_),
    () => business.changeBankAccount(1, account_), () => business.removeBankAccount(1),
  ];
  for (const [at, call] of calls.entries()) {
    const before = heard.length;
    await assert.doesNotReject(call, `${at}: ${call}`);
    assert.ok(heard.length > before, `${call} has asked nothing`);
  }
  const wrong = new Set<string>();
  for (const { name, params } of heard) {
    const sample = samples.get(name)!.request as Loose;
    const { optional = [], extra = {} } = overrides[name] ?? {};
    // One setting at a time, whatever the sample shows.
    if (sample.params === null || name === "setting.update") continue;
    const mayLack = [...optional, ...Object.keys(extra), ...(sample.optional ?? [])];
    try {
      hasForm(parseJson(params!), sample.params, name, (field) => mayLack.includes(field));
    } catch (error) {
      wrong.add((error as Error).message);
    }
  }
  assert.deepEqual([...wrong], []);
});

test("every kind of frame is understood", () => {
  const data = (name: string) => read(`socket/${name}.json`).received?.data;
  const kinds = new Map<string, string>();
  for (const name of ["0501-0", "0510-1", "0511-1"]) {
    const entries = readEntries(data(name), UID);
    assert.ok(entries.length > 0, name);
    for (const entry of entries) if (entry.is === "message") kinds.set((entry.message.raw as Loose).msgType, entry.message.content.kind);
  }
  assert.deepEqual([kinds.get("webchat"), kinds.get("chat.photo"), kinds.get("chat.sticker"), kinds.get("share.file"), kinds.get("chat.voice")], ["text", "photo", "sticker", "file", "voice"]);
  assert.deepEqual([...kinds].filter(([, kind]) => kind === "unsupported"), []);
  assert.ok(readReactions(data("0612-0"), UID).length > 0);
  assert.ok(readTyping(data("0602-0"), UID).length > 0);
  assert.ok(readControls(data("0601-0")).length > 0);
  const receipts = readReceipts(502, 0, data("0502-0"), UID);
  assert.ok(receipts.delivered.length + receipts.seen.length > 0);
  assert.ok(readReceipts(522, 0, data("0522-0"), UID).seen.length > 0);
});

test("nothing that strangers send makes it fail", () => {
  const odd = [null, 0, "", "x", "{", "[]", [], {}, { title: 1 }, { params: "{\"a\"" }, { params: { actions: [null, { data: "[]" }] } }, [null], [{ type: "l.a.header" }]];
  const types = ["webchat", "chat.photo", "chat.sticker", "share.file", "chat.voice", "chat.video.msg", "chat.gif", "chat.recommended", "chat.link", "chat.ecard", "group.poll", "chat.webcontent", "chat.todo", "chat.list.action", "chat.location.new", "chat.undo", "chat.delete", "?"];
  for (const msgType of types) {
    for (const content of odd) {
      const entry = { msgId: "1", cliMsgId: "1", uidFrom: "8", idTo: "7", ts: "1", dName: "A", msgType, content, quote: content, mentions: content };
      assert.ok(readContent(entry).kind);
      readEntries({ msgs: [entry, null, 1], groupMsgs: [entry] }, "7");
    }
  }
  for (const data of odd) for (const read of [readEntries, readReactions, readTyping]) read({ msgs: data, reacts: [data], actions: [data], controls: [data] } as Loose, "7");
  for (const data of odd) readReceipts(502, 0, { delivereds: [data], seens: [data], groupSeens: [data], clearUnreads: [data] }, "7");
  for (const data of odd) readControls({ controls: [data, { content: data }] });
});

test("what was sent to a group comes in pages, and one that cannot be passed on does not keep the others", async (context) => {
  const entry = { id: 5, type: "file", src_url: "https://x.zdn.vn/x", thumb_url: "", file_name: "a.txt", file_size: 3, checksum: "c", owner_id: "8", owner_name: "An", global_msg_id: 1000000000482, client_msg_id: 1700000000481, created_time: 1700000000000 };
  const { zalo } = await account(context, {
    "mediastore.list": (params: Loose) => (params.last_id ? { items: [{ id: 6, type: "file" }], last_id: 5, has_more: 1 } : { items: [entry], last_id: 5, has_more: 1 }),
    "message.mforward": (params: Loose) => ({ fail: [], success: params.toIds.slice(1).map(({ clientId }: Loose) => ({ clientId, msgId: 1000000000483 })) }),
  });
  const first = await zalo.media.sharedIn("200", "file");
  assert.equal(first.next, "5");
  const [item] = first.items;
  assert.deepEqual([item?.name, item?.size, item?.messageId, item?.clientId, item?.senderId, item?.kind], ["a.txt", 3, "1000000000482", "1700000000481", "8", "file"]);
  // An entry without an address is left out, and a page that leads to itself is the last one.
  assert.deepEqual(await zalo.media.sharedIn("200", "file", { from: "5" }), { items: [] });
  const message = { id: "1", clientId: "1", thread: user("8"), senderId: "8", content: { kind: "text", text: "a", styles: [] } } as unknown as Message;
  const results = await zalo.messages.forwardToAll(message, [user("8"), user("9")]);
  assert.deepEqual(results.map(({ thread, sent, error }) => [thread.id, sent?.id, (error as ZaloError | undefined)?.code]), [["8", undefined, "rejected"], ["9", "1000000000483", undefined]]);
  await assert.rejects(zalo.media.renewPicture(message), (error: ZaloError) => error.code === "invalid");
});
