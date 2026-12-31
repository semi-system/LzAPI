import assert from "node:assert/strict";
import { test } from "node:test";
import { type ZaloError, group, user } from "../../src/index.ts";
import { next, signedIn } from "./client.ts";
import { until } from "./server.ts";

const refused = (code: string) => (error: unknown) => (error as ZaloError).code === code;

test("friends", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("add_stranger", "7", "55", "Lạ", "0900000055");
  assert.deepEqual((await zalo.friends.list()).filter(({ id }) => id !== zalo.notes?.id).map(({ id, name }) => [id, name]).slice(0, 2), [["8", "An"], ["10", "Bình"]]);
  assert.equal((await zalo.friends.findByPhone("0900 000 055"))?.id, "55");
  assert.equal(await zalo.friends.findByPhone("0900 000 056"), undefined);
  assert.equal((await zalo.friends.profile("55"))?.name, "Lạ");
  await assert.rejects(zalo.friends.findByPhone("12"), refused("invalid"));

  await zalo.friends.rename("8", "An béo");
  assert.equal((await zalo.friends.list())[0]!.name, "An béo");
  await zalo.friends.rename("8", "");
  assert.equal((await zalo.friends.list())[0]!.name, "An");

  await zalo.friends.request("55", "chào");
  assert.deepEqual((await zalo.friends.sent()).map(({ person, message }) => [person.id, message]), [["55", "chào"]]);
  await zalo.friends.takeBack("55");
  assert.deepEqual(await zalo.friends.sent(), []);

  const tells = next(zalo, "friend");
  await server.do("ask_friend", "7", "55", "kết bạn nhé");
  assert.equal((await tells).type, "fr");
  assert.deepEqual((await zalo.friends.received()).map(({ person, message }) => [person.id, message]), [["55", "kết bạn nhé"]]);
  await zalo.friends.accept("55");
  assert.ok((await zalo.friends.list()).some(({ id }) => id === "55"));
  await zalo.friends.remove("55");
  await zalo.friends.block("8");
  assert.equal((await zalo.friends.list()).find(({ id }) => id === "8")?.isBlocked, true);
  await zalo.friends.unblock("8");
});

test("groups", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("set_owner", "7", "90", "7");
  const [about] = await zalo.groups.list();
  assert.deepEqual([about!.id, about!.name, about!.role, about!.total], ["90", "Nhóm", "owner", 3]);
  const members = await zalo.groups.members("90");
  assert.deepEqual(members.map(({ id, name, role }) => [id, name, role]), [["7", "Tôi", "owner"], ["8", "An", "member"], ["10", "Bình", "member"]]);

  await zalo.groups.promote("90", ["8"]);
  assert.deepEqual((await zalo.groups.get("90")).deputyIds, ["8"]);
  await zalo.groups.demote("90", ["8"]);
  await zalo.groups.rename("90", "Nhóm mới");
  await zalo.groups.change("90", { joinApproval: true });
  const changed = await zalo.groups.get("90");
  assert.deepEqual([changed.name, changed.settings.joinApproval, changed.settings.writingLocked], ["Nhóm mới", true, false]);

  const link = await zalo.groups.openLink("90");
  assert.equal(await zalo.groups.link("90"), link);
  await zalo.groups.closeLink("90");
  assert.equal(await zalo.groups.link("90"), undefined);

  await server.do("knock", "7", "90", "55", "Lạ");
  assert.deepEqual((await zalo.groups.waiting("90")).map(({ id }) => id), ["55"]);
  await zalo.groups.review("90", ["55"], true);
  assert.ok((await zalo.groups.members("90")).some(({ id }) => id === "55"));
  assert.deepEqual(await zalo.groups.remove("90", ["55"]), []);
  await zalo.groups.block("90", ["10"]);
  assert.deepEqual((await zalo.groups.blocked("90")).map(({ id }) => id), ["10"]);

  const made = await zalo.groups.create("Ba người", ["8", "10"]);
  assert.deepEqual(made.failedIds, []);
  assert.ok((await zalo.groups.ids()).includes(made.id));
  await zalo.groups.setAvatar("90", Buffer.from("jpeg"));

  await server.do("offer_group", "7", "https://zalo.me/g/abc123", "95", "Mở", false);
  assert.equal((await zalo.groups.lookAtLink("https://zalo.me/g/abc123")).name, "Mở");
  assert.equal(await zalo.groups.join("https://zalo.me/g/abc123"), "joined");
  await server.do("offer_group", "7", "https://zalo.me/g/abc124", "96", "Kín", true);
  assert.equal(await zalo.groups.join("https://zalo.me/g/abc124"), "waiting");
  await assert.rejects(zalo.groups.join("https://example.com/g/abc"), refused("invalid"));

  await server.do("invite", "7", "97", "Mời", "An", false);
  assert.deepEqual((await zalo.groups.invitations()).map(({ groupId, by }) => [groupId, by]), [["97", "An"]]);
  assert.equal(await zalo.groups.acceptInvitation("97"), "joined");
  await zalo.groups.leave("97", true);
  await zalo.groups.dissolve("90");
  assert.ok(!(await zalo.groups.ids()).includes("90"));
});

test("polls, notes, reminders and pins", async (context) => {
  const { zalo } = await signedIn(context);
  const comes = next(zalo, "message");
  const made = await zalo.boards.createPoll("90", "Đi đâu?", ["Biển", "Núi"], { several: true, extendable: true });
  const { content } = await comes;
  assert.deepEqual(content, { kind: "poll", pollId: made.id, question: "Đi đâu?" });
  await zalo.boards.vote(made.id, [made.options[1]!.id]);
  await zalo.boards.addOptions(made.id, ["Ở nhà"], [made.options[1]!.id]);
  const poll = await zalo.boards.poll(made.id);
  assert.deepEqual(poll.options.map(({ text, isOurs }) => [text, isOurs]), [["Biển", false], ["Núi", true], ["Ở nhà", false]]);
  await zalo.boards.closePoll(made.id);
  assert.equal((await zalo.boards.poll(made.id)).isClosed, true);
  await assert.rejects(zalo.boards.createPoll("90", "?", ["a", "a"]), refused("invalid"));

  const note = await zalo.boards.createNote("90", "Mang nước");
  await zalo.boards.changeNote("90", note.id, "Mang nhiều nước");
  assert.deepEqual((await zalo.boards.list("90")).notes.map(({ text }) => text), ["Mang nhiều nước"]);
  await zalo.boards.removeNote("90", note.id);
  assert.deepEqual((await zalo.boards.list("90")).notes, []);

  for (const thread of [user("8"), group("90")]) {
    const startsAt = 1_900_000_000_000;
    const reminder = await zalo.boards.createReminder(thread, "Họp", startsAt, "weekly");
    await zalo.boards.changeReminder(thread, reminder, { title: "Họp nhóm" });
    assert.deepEqual((await zalo.boards.reminders(thread)).map(({ title, startsAt, repeat }) => [title, startsAt, repeat]), [["Họp nhóm", startsAt, "weekly"]]);
    await zalo.boards.removeReminder(thread, reminder.id);
    assert.deepEqual(await zalo.boards.reminders(thread), []);

    const copy = next(zalo, "message", ({ content }) => content.kind === "text");
    await zalo.messages.send(thread, "ghim cái này");
    const message = await copy;
    await zalo.boards.pin(message);
    const [pin] = await zalo.boards.pins(thread);
    assert.deepEqual([pin!.kind, pin!.title, pin!.message?.id], ["message", "ghim cái này", message.id]);
    await zalo.boards.unpin(thread, pin!.id);
    assert.deepEqual(await zalo.boards.pins(thread), []);
  }
});

test("how conversations are arranged", async (context) => {
  const { server, zalo } = await signedIn(context);
  const { conversations } = zalo;
  const [an, all] = [user("8"), group("90")];
  await conversations.pin(an);
  await conversations.pin(all);
  assert.deepEqual((await conversations.pinned()).length, 2);
  await conversations.pin(an, false);
  assert.deepEqual(await conversations.pinned(), [all]);
  await conversations.mute(all);
  assert.deepEqual(await conversations.muted(), [{ thread: all, until: Infinity }]);
  await conversations.mute(all, 0);
  assert.deepEqual(await conversations.muted(), []);
  await conversations.mark(an);
  assert.deepEqual(await conversations.marked(), [an]);
  await conversations.mark(an, false);
  assert.deepEqual(await conversations.marked(), []);
  await conversations.setHiddenPin("1234");
  await conversations.hide(an);
  assert.deepEqual(await conversations.hidden(), { pin: "81dc9bdb52d04dc20036dbd8313ed055", threads: [an] });
  await conversations.hide(an, false);
  await conversations.setLifetime(an, 7);
  assert.deepEqual(await conversations.lifetimes(), [{ thread: an, lifetimeMs: 604_800_000 }]);
  await conversations.useTwoBoxes(true);
  assert.deepEqual((await server.asked("/api/setting/update")).at(-1), { archivedChatStatus: 1 });
  await conversations.putAside(an);
  assert.deepEqual(await conversations.setAside(), [an]);

  await server.do("set_labels", "7", [{ id: 4, text: "Việc", color: "#ff0000", conversations: ["u8"], offset: 1, secret: "kept" }]);
  await conversations.createLabel("Nhà", "#00ff00");
  await conversations.setLabel(an, 5);
  await conversations.changeLabel(4, { name: "Công việc" });
  assert.deepEqual(await conversations.labels(), [
    { id: 4, name: "Công việc", color: "#ff0000", threads: [] },
    { id: 5, name: "Nhà", color: "#00ff00", threads: [an] },
  ]);
  assert.match((await server.asked("/api/convlabel/update")).at(-1).labelData, /"secret":"kept"/);
});

test("the own profile, stickers and prepared texts", async (context) => {
  const { server, zalo } = await signedIn(context);
  assert.ok((await zalo.profile.me()).id);
  await zalo.profile.change({ name: "Tôi đây", birthday: "1990-02-01", gender: "female" });
  const me = await zalo.profile.me();
  assert.deepEqual([me.name, me.gender], ["Tôi đây", "female"]);
  await zalo.profile.setAvatar(Buffer.from("jpeg"));
  await server.do("add_own_picture", "7", "31", `${server.url}files/x`);
  await zalo.profile.deleteAvatar("31");
  assert.ok(!(await zalo.profile.avatars()).some(({ id }) => id === "31"));
  await zalo.profile.setSetting("display_seen_status", 1);
  assert.equal((await zalo.profile.settings()).display_seen_status, 1);

  assert.deepEqual((await zalo.stickers.packs()).map(({ name }) => name).sort(), ["Gấu vui vẻ", "Mèo lười", "Thỏ"]);
  assert.ok((await zalo.stickers.ofPack(11)).length > 0);
  assert.ok((await zalo.stickers.search("cười")).length > 0);
  assert.ok((await zalo.stickers.searchGifs("mèo")).gifs.length > 0);

  await zalo.quickMessages.create("chao", "Chào bạn");
  const [quick] = await zalo.quickMessages.list();
  await zalo.quickMessages.change(quick!.id, "chao", "Chào bạn nhé");
  assert.equal((await zalo.quickMessages.list())[0]!.text, "Chào bạn nhé");
  await zalo.quickMessages.remove(quick!.id);
  assert.deepEqual(await zalo.quickMessages.list(), []);
});

test("translations, words of recordings, links, and the latest messages", async (context) => {
  const { server, zalo } = await signedIn(context);
  assert.ok(await zalo.messages.translate(user("8"), "hello", "vi"));
  await server.do("say", "7", "xin chào");
  assert.equal(await zalo.media.voiceToText("https://x.zdn.vn/x.aac"), "xin chào");
  assert.ok((await zalo.messages.previewLink("https://example.com/"))?.title);
  assert.equal(await zalo.messages.previewLink("javascript:1"), undefined);
  await server.do("preload", "7", true);
  await server.do("push", "7", "8", "cuối cùng");
  await until(async () => (await zalo.messages.latest()).some(({ content }) => content.kind === "text" && content.text === "cuối cùng"));
});
