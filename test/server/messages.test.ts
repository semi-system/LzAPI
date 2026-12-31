import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryStore, REACTIONS, Zalo, type ZaloError, group, user } from "../../src/index.ts";
import { at, next, signIn, signedIn } from "./client.ts";
import { until } from "./server.ts";

/** One pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==", "base64");

test("text comes and goes", async (context) => {
  const { server, zalo } = await signedIn(context);
  const comes = next(zalo, "message");
  await server.do("push", "7", "8", "chào 👋");
  const message = await comes;
  assert.deepEqual(message.content, { kind: "text", text: "chào 👋", styles: [] });
  assert.deepEqual([message.thread, message.senderId, message.senderName, message.outgoing], [user("8"), "8", "An", false]);

  const copy = next(zalo, "message");
  const sent = await zalo.messages.reply(message, "đây", { styles: [{ start: 0, length: 3, look: "b" }] });
  const own = await copy;
  assert.deepEqual([own.id, own.clientId, own.outgoing, own.quote?.id], [sent.id, sent.clientId, true, message.id]);
  const [asked] = await server.asked("/api/message/quote");
  assert.equal(asked.qmsg, "chào 👋");
  assert.equal(asked.qmsgId, Number(message.id));
});

test("groups, with mentions", async (context) => {
  const { server, zalo } = await signedIn(context);
  const comes = next(zalo, "message");
  await server.do("push_in_group", "7", "90", "8", "ai đi?");
  const message = await comes;
  assert.deepEqual([message.thread, message.senderId], [group("90"), "8"]);
  const copy = next(zalo, "message");
  await zalo.messages.send(message.thread, "@Tất cả @An đi", { mentions: [{ start: 0, length: 7 }, { userId: "8", start: 8, length: 3 }] });
  assert.deepEqual((await copy).mentions, [{ start: 0, length: 7 }, { userId: "8", start: 8, length: 3 }]);
  const plain = next(zalo, "message");
  await zalo.messages.send(group("90"), "ừ");
  assert.equal((await plain).content.kind, "text");
});

test("pictures, files, recordings and films", async (context) => {
  const { zalo } = await signedIn(context);
  const photo = next(zalo, "message");
  await zalo.messages.sendPhoto(user("8"), { name: "a.png", bytes: PNG }, { caption: "một" });
  const { content } = await photo;
  assert.ok(content.kind === "photo");
  assert.deepEqual([content.caption, content.width, content.height], ["một", 1, 1]);
  assert.deepEqual(await zalo.media.download(content.url), PNG);

  const albums: string[] = [];
  zalo.on("message", ({ content }) => content.kind === "photo" && albums.push(`${content.album?.place}/${content.album?.count}`));
  await zalo.messages.sendAlbum(user("8"), [{ name: "a.png", bytes: PNG }, { name: "b.png", bytes: PNG }]);
  await until(() => albums.length === 2);
  assert.deepEqual(albums, ["0/2", "1/2"]);

  // Three pieces, whose address only comes over the connection.
  const bytes = Buffer.alloc(5_000_000, "đ");
  const progress: number[] = [];
  const file = next(zalo, "message", ({ content }) => content.kind === "file");
  const sent = await zalo.messages.sendFile(user("8"), { name: "tệp.txt", bytes }, { onProgress: (sent) => progress.push(sent) });
  assert.deepEqual([(await file).id, (await file).clientId], [sent.id, sent.clientId]);
  const got = (await file).content;
  assert.ok(got.kind === "file");
  assert.deepEqual([got.name, got.size, got.checksum.length], ["tệp.txt", bytes.length, 32]);
  assert.deepEqual(progress, [2 << 20, 4 << 20, 5_000_000]);
  assert.deepEqual(await zalo.media.download(got.url), bytes);

  const again = next(zalo, "message", ({ content }) => content.kind === "file");
  await zalo.messages.forward(await file, user("8"));
  assert.deepEqual((await again).content, got);

  const voice = next(zalo, "message", ({ content }) => content.kind === "voice");
  await zalo.messages.sendVoice(user("8"), { name: "x.aac", bytes: Buffer.alloc(100, 1) }, 1500);
  const sound = (await voice).content;
  assert.ok(sound.kind === "voice" && sound.durationMs === 1500);

  const film = next(zalo, "message", ({ content }) => content.kind === "video");
  await zalo.messages.sendVideo(user("8"), { name: "x.mp4", bytes }, { thumb: { name: "x.png", bytes: PNG }, width: 640, height: 480, durationMs: 9000, caption: "phim" });
  const seen = (await film).content;
  assert.ok(seen.kind === "video");
  assert.deepEqual([seen.width, seen.height, seen.durationMs, seen.caption], [640, 480, 9000, "phim"]);
});

test("stickers, links and cards", async (context) => {
  const { zalo } = await signedIn(context);
  const sticker = next(zalo, "message");
  await zalo.messages.sendSticker(user("8"), { id: 5, category: 6, type: 7 });
  assert.deepEqual((await sticker).content, { kind: "sticker", sticker: { id: 5, category: 6, type: 7 }, url: "https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=5&size=130" });
  const link = next(zalo, "message");
  const preview = { url: "https://example.com/a", title: "Trang", description: "", site: "example.com", thumb: "" };
  await zalo.messages.sendLink(user("8"), "https://example.com/a", { text: "xem https://example.com/a", preview });
  const page = (await link).content;
  assert.ok(page.kind === "link");
  assert.deepEqual([page.url, page.title, page.text], ["https://example.com/a", "Trang", "xem https://example.com/a"]);
});

test("taking back, reacting, deleting", async (context) => {
  const { server, zalo } = await signedIn(context);
  const messages = [];
  for (const text of ["a", "b", "c"]) {
    const copy = next(zalo, "message");
    await zalo.messages.send(user("8"), text);
    messages.push(await copy);
  }
  const gone = next(zalo, "recall");
  await zalo.messages.recall(messages[0]!);
  assert.equal((await gone).id, messages[0]!.id);
  assert.deepEqual(await zalo.messages.recallAll(messages.slice(1)), [true, true]);

  const reacts = next(zalo, "reaction");
  await zalo.messages.react(messages[1]!, REACTIONS.cry);
  const reaction = await reacts;
  assert.deepEqual([reaction.messageId, reaction.icon, reaction.senderId], [messages[1]!.id, ":-((", "7"]);
  await zalo.messages.delete([messages[2]!]);
  const [deleted] = await server.asked("/api/message/delete");
  assert.deepEqual([deleted.onlyMe, deleted.msgs.length, deleted.msgs[0].ownerId], [1, 1, "7"]);
});

test("seen and typing", async (context) => {
  const { server, zalo } = await signedIn(context);
  const typing = next(zalo, "typing");
  await server.do("write_slowly", "7", "8", null);
  assert.deepEqual(await typing, { thread: user("8"), userId: "8" });
  const copy = next(zalo, "message");
  await zalo.messages.send(user("8"), "a");
  const seen = next(zalo, "seen");
  await server.do("see", "7", "8", (await copy).id);
  assert.deepEqual([(await seen).thread, (await seen).messageId], [user("8"), (await copy).id]);

  const comes = next(zalo, "message");
  await server.do("push", "7", "8", "b");
  await zalo.messages.markSeen(await comes);
  await zalo.messages.typing(user("8"));
  await zalo.messages.typing(user("8"));
  assert.equal((await server.asked("/api/message/typing")).length, 1);
  assert.equal(JSON.parse((await server.asked("/api/message/seenv2"))[0].msgInfos).senderId, "8");
});

test("what was missed comes once, and is no news the first time", async (context) => {
  const { server, zalo } = await signedIn(context);
  const comes = next(zalo, "message");
  await server.do("push", "7", "8", "một");
  await comes;
  zalo.disconnect();
  const saved = zalo.exportSession();
  await server.do("push", "7", "8", "hai");

  const back = await Zalo.resume(saved, at(server));
  context.after(() => back.disconnect());
  const texts: string[] = [];
  back.on("message", ({ content }) => content.kind === "text" && texts.push(content.text));
  back.on("old-message", ({ content }) => content.kind === "text" && texts.push(`old ${content.text}`));
  await back.connect();
  await until(() => texts.includes("hai"));
  await server.do("drop_sockets", "7");
  await next(back, "connected");
  await server.do("push", "7", "8", "ba");
  await until(() => texts.includes("ba"));
  assert.deepEqual(texts, ["hai", "ba"]);

  const fresh = await signIn(context, server, "7");
  const old: string[] = [];
  fresh.on("message", () => assert.fail("history is no news"));
  fresh.on("old-message", ({ content }) => content.kind === "text" && old.push(content.text));
  await fresh.connect();
  await until(() => old.length === 3);
});

test("a listener that throws does not cost the others anything", async (context) => {
  const { server, zalo } = await signedIn(context);
  const thrown: unknown[] = [];
  const others = process.listeners("uncaughtException");
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", (error) => thrown.push(error));
  context.after(() => {
    process.removeAllListeners("uncaughtException");
    for (const other of others) process.on("uncaughtException", other);
  });
  const texts: string[] = [];
  zalo.on("message", ({ content }) => {
    if (content.kind === "text") texts.push(content.text);
    throw new Error("a mistake");
  });
  for (const text of ["một", "hai"]) await server.do("push", "7", "8", text);
  await until(() => texts.length === 2 && thrown.length === 2);
});

test("connecting, giving up, and connecting again at once", async (context) => {
  const { server, zalo } = await signedIn(context);
  zalo.disconnect();
  assert.equal(zalo.isConnected, false);
  const given = zalo.connect();
  zalo.disconnect();
  await assert.rejects(given, (error: ZaloError) => error.code === "cancelled");
  for (let n = 0; n < 3; n++) {
    zalo.disconnect();
    await zalo.connect();
  }
  // This goes over the new connection.
  const voice = next(zalo, "message", ({ content }) => content.kind === "file");
  await zalo.messages.sendFile(user("8"), { name: "a.txt", bytes: Buffer.from("a") });
  await voice;
  await zalo.encrypted.use(new MemoryStore());
  await zalo.encrypted.becomeKnown();
  await until(async () => (await server.do("open_sockets", "7")) === 1, "a single connection");
});

test("a lost answer is told, and nothing is sent twice", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("lose_replies", "7", true);
  await assert.rejects(zalo.messages.send(user("8"), "một lần"), (error: ZaloError) => error.code === "no-reply");
  await server.do("lose_replies", "7", false);
  assert.equal((await server.asked("/api/message/sms")).length, 1);
  await server.do("refuse_messages", "7", 114);
  await assert.rejects(zalo.messages.send(user("8"), "x"), (error: ZaloError) => error.code === "rejected" && error.serverCode === 114);
  await assert.rejects(async () => zalo.messages.send({ type: "user", id: "../8" }, "x"), (error: ZaloError) => error.code === "invalid");
});
