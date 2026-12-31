import assert from "node:assert/strict";
import { test } from "node:test";
import { Order } from "../src/call/order.ts";
import { Assembler, Lane, PictureSender } from "../src/call/picture.ts";
import * as relay from "../src/call/relay.ts";
import * as rtcp from "../src/call/rtcp.ts";
import * as rtp from "../src/call/rtp.ts";
import { publicAddress } from "../src/call/way.ts";

// The expected bytes are those of the tests of Semlz, whose calls have worked with a phone.
const WHO: relay.Parties = { us: 0x01020304, them: 0x05060708, call: 0x11121314, session: "ab", weCalled: true, isRoom: false };
const TOKEN = 0xa1a2a3a4;
const bytes = (packet: Buffer | undefined) => [...(packet ?? [])];

test("what the relay is told", () => {
  assert.deepEqual(bytes(relay.register(WHO)), [1, 0x7e, 0, 0, 0, 0, 0, 0, 0, 0, 4, 3, 2, 1, 0, 0, 0, 0, 11, 0, 2, 0x14, 0x13, 0x12, 0x11, 8, 7, 6, 5, 2, 0, 97, 98]);
  assert.equal(relay.register({ ...WHO, weCalled: false })[18], 12);
  assert.deepEqual(bytes(relay.register({ ...WHO, weCalled: false, isRoom: true })).slice(10), [4, 3, 2, 1, 0, 0, 0, 0, 12, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 97, 98]);
  assert.deepEqual(bytes(relay.ping(WHO, TOKEN)).slice(10), [4, 3, 2, 1, 0xa4, 0xa3, 0xa2, 0xa1, 2, 0, 1, 2, 0, 97, 98]);
  assert.equal(relay.echo(7, 1_766_700_000).toString("latin1", 21), "\x0a\x001766700000");
  const offer = relay.offer(WHO, TOKEN, 3, [{ id: 2, kbit: 600, width: 640, height: 360 }]);
  assert.deepEqual(bytes(offer), [1, 1, 0, 0, 0, 0, 3, 0, 0, 0, 4, 3, 2, 1, 0xa4, 0xa3, 0xa2, 0xa1, 32, 0, 12, 10, 0, 1, 2, 0x58, 2, 0, 0, 0x80, 2, 0x68, 1]);
  assert.deepEqual(bytes(relay.want(WHO, TOKEN, 4, [[7, 1], [0x0201, 0xff]])).slice(18), [32, 0, 13, 11, 0, 2, 7, 0, 0, 0, 1, 1, 2, 0, 0, 0xff]);
});

test("what the relay says", () => {
  assert.deepEqual(relay.read(relay.echo(7, 1)), { is: "echo", number: 7 });
  const told = (command: number, part: number, ...body: number[]) => Buffer.from([2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 7, 0, 0, 0, 0, 0, 0, 0, command, 0, part, ...body]);
  assert.deepEqual(relay.read(told(50, 0, 7, 0, 0, 0, 1, 2, 0, 0)), { is: "room", people: [7, 0x0201] });
  assert.equal(relay.read(told(50, 0, 7, 0, 0)), undefined);
  assert.deepEqual(relay.read(told(3, 98)), { is: "left", who: 7 });
  assert.deepEqual(relay.read(told(3, 1)), { is: "ended" });
  assert.equal(relay.read(told(3, 5)), undefined);
  assert.deepEqual(relay.read(told(11, 2, 0x96, 0xff, 0xff, 0xff).fill(0x7e, 1, 2)), { is: "refused", code: -106 });
  for (let length = 0; length < 40; length++) relay.read(Buffer.alloc(length, 0x80));
});

test("sound", () => {
  const sender = new rtp.SoundSender(9, 0xffff, 0xffffffff);
  const first = sender.next(Buffer.from("mot"), true).packet;
  const second = sender.next(Buffer.from("hai"), false).packet;
  const read = rtp.read(first)!;
  assert.deepEqual([read.kind, read.marked, read.source, read.sequence, read.timestamp, read.payload.toString()], [112, true, 9, 0xffff, 0xffffffff, "mot"]);
  assert.deepEqual([rtp.read(second)!.sequence, rtp.read(second)!.timestamp], [0, 319]);
  assert.deepEqual(bytes(second.subarray(12, 20)), [0xbe, 0xde, 0, 1, 0x51, 0, 2, 0]);
  assert.deepEqual(relay.read(relay.sound(5, first)), { is: "media", packet: first });
  assert.deepEqual(relay.read(Buffer.concat([Buffer.of(4), first])), { is: "media", packet: first });
});

test("reports", () => {
  const received = new rtcp.Received();
  // Four of five have come.
  for (const n of [65534, 65535, 1, 2]) received.note(77, n, 0, 0);
  received.heard(0x12345678, 1_766_700_000_500);
  const sender = new rtp.SoundSender(9, 0, 0);
  sender.next(Buffer.from("abc"), false);
  const report = rtcp.report(sender, received, 1_766_700_002_000);
  const word = (at: number) => report.readUInt32BE(4 * at);
  assert.deepEqual(bytes(report.subarray(0, 4)), [0x81, 200, 0, 12]);
  assert.deepEqual([word(1), word(4), word(5), word(6), word(7), word(8)], [9, 320, 1, 3, 77, ((51 << 24) | 1) >>> 0]);
  assert.deepEqual([word(9), word(11), word(12)], [65_536 + 2, 0x12345678, 3 << 15]);
  assert.deepEqual(bytes(report.subarray(52)), [0x81, 202, 0, 2, 0, 0, 0, 9, 1, 0, 0, 0]);
  assert.equal(relay.read(relay.report(5, report))?.is, "report");
  assert.deepEqual(rtcp.read(rtcp.askAgain(1, 9, [5, 0xffff]), 9).wanted, [5, 0xffff]);
  assert.equal(rtcp.read(rtcp.askForWhole(1, 9), 9).wantsWhole, true);
  assert.equal(rtcp.read(rtcp.receipt(1, received), 77).lost, 0);
});

/** Reads a report as the draft describes it: numbers with their time in ms, or `undefined` where one is missing. */
function readArrivals(report: Buffer): [number, number | undefined][] {
  assert.deepEqual([report[0]! & 0xdf, report[1], report.length], [0x8f, 205, 4 * (report.readUInt16BE(2) + 1)]);
  const [first, count] = [report.readUInt16BE(12), report.readUInt16BE(14)];
  let time = report.readUIntBE(16, 3) * 64;
  const marks: number[] = [];
  let at = 20;
  for (; marks.length < count; at += 2) {
    const chunk = report.readUInt16BE(at);
    if (chunk >> 15 === 0) marks.push(...Array(chunk & 0x1fff).fill(chunk >> 13));
    else for (let place = 0; place < 7; place++) marks.push((chunk >> (12 - 2 * place)) & 3);
  }
  return marks.slice(0, count).map((mark, n) => {
    if (mark === 0) return [(first + n) & 0xffff, undefined];
    time += (mark === 1 ? report[at]! : report.readInt16BE(at)) * 0.25;
    at += mark;
    return [(first + n) & 0xffff, time];
  });
}

test("which packets have come, and when", () => {
  const arrivals = new rtcp.Arrivals();
  assert.equal(arrivals.report(1, 2), undefined);
  for (const [number, ms] of [[65534, 1000], [65535, 1003], [1, 1010], [0, 1012], [3, 1200]] as const) arrivals.note(number, ms * 1000);
  assert.deepEqual(readArrivals(arrivals.report(1, 2)!), [[65534, 1000], [65535, 1003], [0, 1012], [1, 1010], [2, undefined], [3, 1200]]);
  assert.equal(arrivals.report(1, 2), undefined);
  // What was said to be missing comes after all.
  arrivals.note(4, 1_210_000);
  arrivals.note(2, 1_211_000);
  const again = readArrivals(arrivals.report(1, 2)!);
  assert.deepEqual([again[0], again.at(-1)], [[2, 1211], [4, 1210]]);
  for (let n = 0; n < 1000; n++) arrivals.note(5 + n, 2_000_000 + n * 1000);
  let told = 0;
  for (let report = arrivals.report(1, 2); report; report = arrivals.report(1, 2)) told += readArrivals(report).length;
  assert.equal(told, 1000);
});

test("pictures are put together, also after a loss", () => {
  const sound = new rtp.SoundSender(1, 0, 0);
  const sender = new PictureSender(1, 65_533, false);
  const film = [5000, 300, 2500, 4000].map((size, n) => Buffer.concat([Buffer.of(0, 0, 0, 1), Buffer.alloc(size, n + 1)]));
  const packets = film.map((picture, n) => sender.next(sound, picture, n === 0 || n === 3, n * 3000).map(({ packet }) => rtp.read(packet)!));
  const whole = new Assembler();
  // Everything but the very first packet arrives backwards.
  packets.flatMap(([first, ...others], n) => (n === 0 ? [first!, ...others.reverse()] : [...others.reverse(), first!])).forEach((packet) => assert.ok(whole.put(packet, 0)));
  for (const picture of film) assert.deepEqual(whole.next(0)?.bytes, picture);
  assert.equal(whole.next(0), undefined);

  const lossy = new Assembler();
  packets.slice(0, 3).flat().filter((_, n) => n !== 6).forEach((packet) => lossy.put(packet, 0));
  assert.deepEqual([lossy.next(0)?.bytes, lossy.next(0)?.bytes], [film[0], film[1]]);
  assert.equal(lossy.next(100), undefined);
  assert.deepEqual([lossy.missing.length, lossy.needsWhole], [1, false]);
  // It is waited for only so long, and then for a whole one.
  assert.equal(lossy.next(200), undefined);
  assert.equal(lossy.needsWhole, true);
  packets[3]!.forEach((packet) => lossy.put(packet, 210));
  assert.deepEqual(lossy.next(210)?.bytes, film[3]);
  assert.equal(lossy.needsWhole, false);
  assert.equal(lossy.put({ ...packets[0]![0]!, kind: 112 }, 0), false);
});

test("sizes of a picture in a room", () => {
  const lane = new Lane();
  assert.equal(lane.follow({ layer: 0, target: 0, sequence: 1 }, 100), "new");
  assert.equal(lane.follow({ layer: 0, target: 0, sequence: 2 }, 200), "same");
  assert.equal(lane.follow({ layer: 1, target: 0, sequence: 2 }, 200), "useless");
  assert.equal(lane.follow({ layer: 3, target: 3, sequence: 9 }, 200), "useless");
  assert.equal(lane.follow({ layer: 3, target: 3, sequence: 9 }, 300), "new");
  const marked = new PictureSender(5, 7, true).next(new rtp.SoundSender(5, 0, 0), Buffer.from("\0\0\0\x01a"), true, 0)[0]!.packet;
  assert.deepEqual(rtp.read(marked)!.mark, { layer: 0, target: 0, sequence: 7 });
});

test("sound that comes unevenly comes out evenly", () => {
  const order = new Order();
  const put = (n: number) => order.put(n & 0xffff, Buffer.from(String(n)));
  assert.equal(order.take(), undefined);
  for (const n of [65534, 65535, 65537]) put(n);
  const taken = () => order.take()?.opus?.toString();
  assert.deepEqual([taken(), taken()], ["65534", "65535"]);
  const gap = order.take()!;
  assert.deepEqual([gap.opus, gap.following?.toString()], [undefined, "65537"]);
  assert.equal(taken(), "65537");
  for (let n = 65538; n < 65541; n++) put(n);
  assert.equal(taken(), "65538");
  for (let n = 0; n < 40; n++) order.take();
  assert.equal(order.take(), undefined);
});

test("only addresses on the internet", () => {
  assert.deepEqual(publicAddress(" 203.0.113.1:4200 "), { host: "203.0.113.1", port: 4200 });
  for (const text of ["10.0.0.1:1", "127.0.0.1:1", "192.168.1.1:80", "172.20.0.1:1", "169.254.0.1:1", "100.64.0.1:1", "224.0.0.1:1", "8.8.8.8:0", "8.8.8.8", "x:1", "[::1]:1", "300.1.1.1:1"]) {
    assert.equal(publicAddress(text), undefined, text);
  }
});
