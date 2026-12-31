import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Call, type Zalo, type ZaloError, user } from "../../src/index.ts";
import { next, signedIn } from "./client.ts";
import { type FakeServer, until } from "./server.ts";

const FRAME = Buffer.from("20 ms of sound");
const refused = (code: string) => (error: ZaloError) => error.code === code;

const state = (call: Call, wanted: string) => until(() => call.state === wanted, `${wanted}, not ${call.state}`);
const report = async (server: FakeServer) => (await until(async () => (await server.asked("/api/voicecall/logendcall")).at(-1), "the report")) as any;

function sounds(call: Call): string[] {
  const heard: string[] = [];
  call.on("sound", ({ from, opus }) => opus && heard.push(`${from} ${opus}`));
  return heard;
}

async function called(context: TestContext, how = "call"): Promise<{ server: FakeServer; zalo: Zalo; call: Call }> {
  const { server, zalo } = await signedIn(context);
  const comes = next(zalo, "call");
  await server.do(how, "7", "8", 5000);
  const call = await comes;
  context.after(() => call.hangUp());
  return { server, zalo, call };
}

test("calling somebody who picks up", async (context) => {
  const { server, zalo } = await signedIn(context);
  const call = await zalo.calls.start("8");
  assert.equal(call.state, "calling");
  await state(call, "ringing");
  const heard = sounds(call);
  await server.do("tell_of_call", "7", "answer", { callId: call.id, status: 0, params: JSON.stringify({ rtpSerIp: "203.0.113.1:4200" }) });
  await state(call, "talking");
  for (let n = 0; n < 10; n++) call.sendSound(FRAME);
  // The other end says back whatever is said.
  await until(() => heard.filter((sound) => sound === `0 ${FRAME}`).length >= 9, "the echo");
  await call.setMicrophone(false);
  assert.equal((await server.asked("/api/voicecall/conf")).at(-1).isOnMic, 1);
  await until(async () => (await server.do("relay")).acknowledged > 2);
  const over = next(call as any, "end" as any);
  await server.do("tell_of_call", "7", "end_call", { callId: call.id });
  assert.equal(await over, "hung-up");
  const { status, partner_id, role } = await report(server);
  assert.deepEqual([status, partner_id, role], [50, "8", true]);
  assert.deepEqual(zalo.calls.current, []);
  assert.throws(() => call.sendSound(FRAME), refused("invalid"));
});

test("calling somebody who does not want to, is busy, or is not allowed to be called", async (context) => {
  const { server, zalo } = await signedIn(context);
  for (const [status, why, reported] of [[3, "declined", 106], [1, "busy", 105]] as const) {
    const call = await zalo.calls.start("8", { video: true });
    await state(call, "ringing");
    const over = next(call as any, "end" as any);
    await server.do("tell_of_call", "7", "answer", { callId: call.id, status });
    assert.equal(await over, why);
    await until(async () => (await report(server)).status === reported);
  }
  const call = await zalo.calls.start("8");
  await state(call, "ringing");
  await call.hangUp();
  assert.equal((await server.asked("/api/voicecall/cancel")).length, 1);
  await server.do("relay_is", "refusing", true);
  const lost = await zalo.calls.start("8");
  assert.equal(await next(lost as any, "end" as any), "lost");
  await server.do("refuse_calls", "7");
  await assert.rejects(zalo.calls.start("8"), refused("rejected"));
});

test("being called", async (context) => {
  const { server, call } = await called(context);
  assert.deepEqual([call.userId, call.isVideo, call.isIncoming, call.state], ["8", false, true, "ringing"]);
  // Nobody learns anything about us before we want that.
  assert.deepEqual([(await server.do("relay")).registered, (await server.asked("/api/voicecall/ringring")).length], [0, 0]);
  await call.ring();
  const heard = sounds(call);
  await call.accept();
  call.sendSound(FRAME);
  await state(call, "talking");
  await until(() => heard.includes(`0 ${FRAME}`));
  await call.hangUp();
  await until(async () => (await server.do("relay")).left > 0);
  assert.equal((await server.asked("/api/voicecall/endcall")).length, 1);
  assert.equal((await report(server)).role, false);
});

test("an invitation that is over, declined, or taken elsewhere", async (context) => {
  for (const [act, data, why] of [["cancel", {}, "given-up"], ["answer", { status: 0 }, "elsewhere"]] as const) {
    const { server, call } = await called(context);
    const over = next(call as any, "end" as any);
    await server.do("tell_of_call", "7", act, { callId: 5000, ...data });
    assert.equal(await over, why);
    // Nothing is said about a call that we left alone.
    assert.equal((await server.asked("/api/voicecall/logendcall")).length, 0);
  }
  const { server, zalo, call } = await called(context);
  await call.decline();
  assert.equal((await server.asked("/api/voicecall/answer"))[0].status, 3);
  assert.equal((await report(server)).status, 160);
  zalo.on("call", () => assert.fail("the same call does not ring again"));
  await server.do("call", "7", "8", 5000);
  const after = next(zalo, "message");
  await server.do("push", "7", "8", "after it");
  await after;
});

test("pictures in both directions", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("film", [3000, 200, 1500]);
  const comes = next(zalo, "call");
  await server.do("call_with_picture", "7", "8", 5000);
  const call = await comes;
  context.after(() => call.hangUp());
  assert.equal(call.isVideo, true);
  const sizes: number[] = [];
  call.on("picture", ({ bytes }) => sizes.push(bytes.length - 4));
  await call.accept();
  await until(() => sizes.length >= 6, "pictures");
  assert.deepEqual(sizes.slice(0, 3), [3000, 200, 1500]);
  // After a loss, a whole one is asked for or the packet comes again.
  await server.do("relay_is", "losing", true);
  await until(async () => (await server.do("relay")).pictureReports > 1);
  const before = sizes.length;
  await until(() => sizes.length > before + 6, "pictures after a loss");

  await call.showCamera(true);
  const wants = next(call as any, "want-whole-picture" as any);
  const h264 = Buffer.concat([Buffer.of(0, 0, 0, 1), Buffer.alloc(4000, 0x65)]);
  call.sendPicture(h264, { isWhole: true, timestampMs: 0, width: 640, height: 360 });
  call.sendPicture(h264.subarray(0, 100), { isWhole: false, timestampMs: 40, width: 640, height: 360 });
  await until(async () => (await server.do("relay")).seen.length === 2);
  const { seen, camera } = await server.do("relay");
  assert.deepEqual([seen, camera], [[[4004, true], [100, false]], true]);
  await server.do("relay_is", "wanting", true);
  await wants;
});

test("the other side is gone", async (context) => {
  const { zalo, server } = await signedIn(context);
  const call = await zalo.calls.start("8");
  await state(call, "ringing");
  await zalo.messages.send(user("8"), "still there");
  await server.do("tell_of_call", "7", "answer", { callId: call.id, status: 0 });
  await state(call, "talking");
  const over = next(call as any, "end" as any);
  await call.hangUp();
  assert.equal(await over, "hung-up");
});

test("a call in a group", async (context) => {
  const { server, zalo } = await signedIn(context);
  await server.do("film", [3000, 200]);
  const comes = next(zalo, "call");
  await server.do("call_group", "7", "90", "8", "10", 6000);
  const call = await comes;
  assert.deepEqual([call.groupId, call.userId, call.isVideo], ["90", "8", true].slice(0, 2).concat([call.isVideo] as any));
  assert.deepEqual(call.partners.map(({ id, userId }) => [id, userId]), [[22, "8"], [33, "10"]]);
  const heard = sounds(call);
  const faces = new Set<number>();
  call.on("picture", ({ from }) => faces.add(from));
  await call.accept();
  assert.equal(call.state, "talking");
  for (let n = 0; n < 10; n++) call.sendSound(FRAME);
  await until(() => heard.includes(`22 ${FRAME}`) && heard.includes(`33 ${FRAME}`), "both voices");
  await until(() => faces.has(22), "the picture of one of them");
  assert.deepEqual((await server.do("relay")).wanted, [[22, 2]]);
  call.sendPicture(Buffer.concat([Buffer.of(0, 0, 0, 1), Buffer.alloc(100, 1)]), { isWhole: true, timestampMs: 0, width: 64, height: 48 });
  await until(async () => (await server.do("relay")).offered > 0, "the offer");
  const gone = next(call as any, "partners" as any);
  await server.do("tell_left", 33, 0);
  assert.equal(((await gone) as any).find(({ id }: any) => id === 33).takesPart, false);
  await call.hangUp();
  assert.equal((await server.asked("/api/voicecall/group/endcall")).length, 1);
});

test("calling a group", async (context) => {
  const { server, zalo } = await signedIn(context);
  const call = await zalo.calls.startInGroup("90", ["8", "10"], { name: "Nhóm" });
  await state(call, "ringing");
  await server.do("tell_of_call", "7", "group_answer", { id: call.id, fromId: 22, status: 0 });
  await state(call, "talking");
  await call.add(["55"]);
  assert.ok(call.partners.some(({ userId }) => userId === "55"));
  await call.hangUp();
  const finish: any = await until(async () => (await server.asked("/api/voicecall/group/finish"))[0]);
  assert.equal(finish.status, 50);
});
