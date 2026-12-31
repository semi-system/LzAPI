import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { FolderStore, MemoryStore, type SecretStore, Zalo, type ZaloError, user } from "../../src/index.ts";
import { at, next, signIn } from "./client.ts";
import { FakeServer, until } from "./server.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==", "base64");

async function two(context: TestContext, stores: SecretStore[] = [new MemoryStore(), new MemoryStore()]) {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", [["8", "An"]]);
  await server.do("add_user", "8", "An", [["7", "Tôi"]]);
  const [me, an] = [await signIn(context, server, "7"), await signIn(context, server, "8")];
  await me.encrypted.use(stores[0]!);
  await an.encrypted.use(stores[1]!);
  await Promise.all([me.connect(), an.connect()]);
  await assert.rejects(me.encrypted.begin("8"), (error: ZaloError) => error.code === "rejected");
  await an.encrypted.becomeKnown();
  await me.encrypted.begin("8");
  await until(() => an.encrypted.isWith(user("7")), "the other side to know");
  return { server, me, an };
}

test("two people write, and the service cannot read it", async (context) => {
  const folder = await mkdtemp(join(tmpdir(), "lzapi-"));
  context.after(() => rm(folder, { recursive: true }));
  const store = new FolderStore(folder);
  const { server, me, an } = await two(context, [store, new MemoryStore()]);
  const comes = next(an, "message");
  await me.messages.send(user("8"), "bí mật một", { styles: [{ start: 0, length: 6, look: "b" }] });
  const message = await comes;
  assert.deepEqual([message.content, message.encrypted], [{ kind: "text", text: "bí mật một", styles: [{ start: 0, length: 6, look: "b" }] }, true]);
  const back = next(me, "message");
  await an.messages.reply(message, "bí mật hai");
  const answer = await back;
  assert.ok(answer.content.kind === "text");
  assert.deepEqual([answer.content.text, answer.quote?.text], ["bí mật hai", "bí mật một"]);

  // The sessions go on after a start.
  me.disconnect();
  const again = await Zalo.resume(me.exportSession(), at(server));
  context.after(() => again.disconnect());
  await again.encrypted.use(new FolderStore(folder));
  await again.connect();
  const third = next(an, "message");
  await again.messages.send(user("8"), "bí mật ba");
  const { content } = await third;
  assert.ok(content.kind === "text" && content.text === "bí mật ba");
  for (const { path, body } of await server.do("requests")) assert.ok(!JSON.stringify(body).includes("bí mật"), path);
  assert.ok(!(await readdir(folder)).some((name) => name.endsWith(".new")));
});

test("pictures, files and everything else are sealed as well", async (context) => {
  const { server, me, an } = await two(context);
  const get = async (send: Promise<unknown>) => {
    const comes = next(an, "message");
    await send;
    const { content, encrypted } = await comes;
    assert.ok(encrypted);
    return content;
  };
  const photo = await get(me.messages.sendPhoto(user("8"), { name: "bí mật.png", bytes: PNG }, { caption: "bí mật" }));
  assert.ok(photo.kind === "photo");
  assert.deepEqual([photo.caption, photo.width], ["bí mật", 1]);
  assert.deepEqual(await an.media.download(photo.url), PNG);
  const words = Buffer.from("bí mật ".repeat(300_000));
  const file = await get(me.messages.sendFile(user("8"), { name: "bí mật.txt", bytes: words }));
  assert.ok(file.kind === "file");
  assert.deepEqual([file.name, file.size], ["bí mật.txt", words.length]);
  assert.deepEqual(await an.media.download(file.url), words);
  for (const kept of await server.do("files")) assert.ok(!kept.includes("bí mật"));
  assert.deepEqual(await get(me.messages.sendSticker(user("8"), { id: 5, category: 6, type: 7 })), {
    kind: "sticker", sticker: { id: 5, category: 6, type: 7 }, url: "https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=5&size=130",
  });
  const film = await get(me.messages.sendVideo(user("8"), { name: "x.mp4", bytes: words }, { thumb: { name: "x.png", bytes: PNG }, width: 64, height: 48, durationMs: 9000, caption: "bí mật" }));
  assert.ok(film.kind === "video");
  assert.deepEqual([film.width, film.durationMs, film.caption], [64, 9000, "bí mật"]);
  const sound = await get(me.messages.sendVoice(user("8"), { name: "x.aac", bytes: Buffer.alloc(99, 1) }, 1500));
  assert.ok(sound.kind === "voice" && sound.durationMs === 1500);
  const card = await get(me.messages.sendContact(user("8"), { id: "8", name: "An" }));
  assert.ok(card.kind === "contact" && card.globalId);
  assert.equal(await an.profile.personBehind(card.globalId), "8");
  // What is sealed for two people is not for others.
  await assert.rejects(an.messages.forward({ content: photo } as any, user("9")), (error: ZaloError) => error.code === "invalid");
});

test("both see the same code until keys change", async (context) => {
  const { server, me, an } = await two(context);
  const first = await me.encrypted.safetyCode("8");
  assert.match(first, /^\d{60}$/);
  assert.equal(await an.encrypted.safetyCode("7"), first);
  assert.equal(await me.encrypted.isDoubted("8"), false);
  // The other one begins again on a new computer, and so with other keys.
  an.disconnect();
  const fresh = await signIn(context, server, "8");
  await fresh.encrypted.use(new MemoryStore());
  await fresh.connect();
  await fresh.encrypted.begin("7");
  await until(() => me.encrypted.isDoubted("8"), "the change to be noticed");
  const second = await me.encrypted.safetyCode("8");
  assert.notEqual(second, first);
  assert.equal(await fresh.encrypted.safetyCode("7"), second);
  await me.encrypted.trust("8");
  assert.equal(await me.encrypted.isDoubted("8"), false);
});

test("without keys a sealed message says so", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", [["8", "An"]]);
  const zalo = await signIn(context, server, "7");
  await zalo.connect();
  const comes = next(zalo, "message");
  await server.do("push_other", "7", "8", "webchat", Buffer.from([1, 0x33, 0x0a, 0x21, 5, ...Buffer.alloc(40, 7)]).toString("base64"));
  assert.deepEqual((await comes).content, { kind: "unsupported", why: "sealed" });
});
