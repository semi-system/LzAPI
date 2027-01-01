import assert from "node:assert/strict";
import { test } from "node:test";
import { Zalo, type ZaloError } from "../../src/index.ts";
import { Session } from "../../src/net/session.ts";
import { at, next, signIn } from "./client.ts";
import { FakeServer } from "./server.ts";

const fails = (code: string, serverCode?: number) => (error: unknown) => {
  assert.equal((error as ZaloError).code, code, String(error));
  if (serverCode !== undefined) assert.equal((error as ZaloError).serverCode, serverCode);
  return true;
};

test("a QR code", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", [["8", "An"]]);
  await server.do("scan_as", "7");
  const seen: string[] = [];
  const zalo = await Zalo.loginWithQR({
    ...at(server),
    onCode: ({ png, again }) => seen.push(`code ${png.length > 0} ${again}`),
    onScanned: ({ name }) => seen.push(name),
  });
  assert.deepEqual(seen, ["code true false", "Tôi"]);
  assert.deepEqual([zalo.id, zalo.name], ["7", "Tôi"]);
  const friends = await zalo.call("social.friend.getfriends", { incInvalid: 1, page: 1, count: 100, avatar_size: 160, actiontime: 0 });
  assert.equal((friends as any)[0].userId, "8");

  const again = await Zalo.resume(JSON.parse(JSON.stringify(zalo.exportSession())), at(server));
  assert.equal(again.id, "7");
  assert.equal((await server.do("requests")).at(-1).device, "7");
  await server.do("expire", "7");
  await assert.rejects(Zalo.resume(zalo.exportSession(), at(server)), fails("session-expired", 600));
});

test("the profile says the name if the session does not", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", []);
  await server.do("scan_as", "7");
  const saved = (await Zalo.loginWithQR({ ...at(server), onCode: () => {} })).exportSession();
  assert.equal((await server.asked("/api/social/profile/me-v2")).length, 0);
  // The real service leaves the name out.
  const refresh = context.mock.method(Session.prototype, "take", function (this: Session, info: any, trusts: any) {
    refresh.mock.restore();
    this.take({ ...info, display_name: undefined, account: undefined }, trusts);
  });
  const zalo = await Zalo.resume({ ...saved, name: "" }, at(server));
  assert.equal(zalo.name, "Tôi");
  assert.equal(zalo.exportSession().name, "Tôi");
});

test("a code that changes, is declined, or is given up", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", []);
  await server.do("change_code");
  await server.do("scan_as", "7");
  const codes: boolean[] = [];
  const controller = new AbortController();
  const waiting = Zalo.loginWithQR({
    ...at(server),
    signal: controller.signal,
    onCode: ({ again, png }) => {
      codes.push(again);
      assert.equal(png.toString("latin1", 1, 4), "PNG");
      if (again) void server.do("scan_as", "7");
    },
  });
  assert.equal((await waiting).id, "7");
  assert.deepEqual(codes, [false, true]);

  const given = new AbortController();
  await assert.rejects(Zalo.loginWithQR({ ...at(server), signal: given.signal, onCode: () => setTimeout(() => given.abort(), 50) }), fails("cancelled"));
  await server.do("decline_codes", true);
  await assert.rejects(Zalo.loginWithQR({ ...at(server), onCode: () => {} }), fails("cancelled"));
});

test("a password, with letters to read", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", []);
  await server.do("set_password", "7", "0900000001", "Mật khẩu 9!");
  await server.do("ask_for_letters", "abcd");
  const asked: boolean[] = [];
  const answers = ["", "xxxx", "abcd"];
  const zalo = await Zalo.loginWithPassword({
    ...at(server),
    phone: "+84 900 000 001",
    password: "Mật khẩu 9!",
    onCaptcha: ({ picture, again }) => {
      assert.ok(picture.length > 0);
      asked.push(again);
      return answers.shift()!;
    },
  });
  assert.equal(zalo.id, "7");
  assert.deepEqual(asked, [false, false, true]);
  await assert.rejects(Zalo.loginWithPassword({ ...at(server), phone: "0900000001", password: "falsch" }), fails("rejected"));
});

test("a session that ends while it is connected", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", []);
  const zalo = await signIn(context, server, "7");
  await zalo.connect();
  const over = next(zalo, "expired");
  await server.do("expire", "7");
  await over;
  assert.equal(zalo.isConnected, false);
});

test("the real service is never reached from tests, and nobody else gets the cookies", async (context) => {
  const server = await FakeServer.start(context);
  await server.do("add_user", "7", "Tôi", []);
  const zalo = await signIn(context, server, "7");
  const saved = zalo.exportSession();
  await assert.rejects(Zalo.resume({ ...saved, auth: "https://wpa.chat.zalo.me/" }, at(server)), fails("blocked-host"));
  await assert.rejects(Zalo.resume(saved), fails("blocked-host"));
});
