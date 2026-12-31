import assert from "node:assert/strict";
import { test } from "node:test";
import { KeyPair } from "../src/crypto/curve.ts";
import { type Bundle, type Identity, MOST_MISSING, type PreKeys, RatchetSession, sealedNumber, senderOf, signPreKey } from "../src/crypto/signal.ts";
import type { ZaloError } from "../src/errors.ts";

interface Device extends PreKeys {
  us: Identity;
  signedKey: { id: number; keys: KeyPair };
  onceKeys: { id: number; keys: KeyPair }[];
}

function make(us: Identity, signedKey: Device["signedKey"], onceKeys: Device["onceKeys"]): Device {
  return {
    us,
    signedKey,
    onceKeys,
    signed: (id) => (id === signedKey.id ? signedKey.keys : undefined),
    once: (id) => onceKeys.find((key) => key.id === id)?.keys,
  };
}

function device(registration: number): Device {
  const key = (id: number) => ({ id, keys: KeyPair.random() });
  return make({ keys: KeyPair.random(), registration }, key(registration + 1), [key(registration + 2), key(registration + 3)]);
}

function bundle(of: Device, once?: number): Bundle {
  const one = once === undefined ? undefined : of.onceKeys[once]!;
  return {
    registration: of.us.registration,
    identity: of.us.keys.public,
    signed: { id: of.signedKey.id, key: of.signedKey.keys.public },
    signature: signPreKey(of.us, of.signedKey.keys),
    ...(one && { once: { id: one.id, key: one.keys.public } }),
  };
}

/** Two that have talked. */
function acquainted() {
  const [anh, ba] = [device(10), device(20)];
  const ofAnh = RatchetSession.begin(anh.us, bundle(ba, 0));
  const first = ofAnh.seal(anh.us, Buffer.from("chao"));
  assert.equal(sealedNumber(first), 3);
  const { session: ofBa, plain, used } = RatchetSession.answer(undefined, ba.us, ba, first.bytes);
  assert.deepEqual([plain.toString(), used], ["chao", 22]);
  return { anh, ofAnh, ba, ofBa };
}

test("what the official library seals can be opened", () => {
  const key = (id: number, secret: number) => ({ id, keys: new KeyPair(Buffer.alloc(32, secret)) });
  const us = make({ keys: new KeyPair(Buffer.alloc(32, 1)), registration: 77 }, key(78, 2), [key(79, 3)]);
  const start = "Myi+RQhPME4SIQVR7NC13UVzim4tEpEMgBco5WoKJrgYcYKh/srbpnN+ERohBTxclwKUg5cC1BQ6eIX2caXhP3aOwChw9O9cFxWS/RRoIkIzCiEFoztuStDAlpmIFbKQfXedTP2L/prdMq7Q2pDELHyd/gwQ";
  const first = Buffer.from(`${start}ABgAIhBErQIU+Hf58vOrbINBfoPOJpxJjJZUhWI=`, "base64");
  const second = Buffer.from(`${start}ARgAIhDHZ/V+vhTIz2uhWWu/hnDksovRZmgudEg=`, "base64");
  // They come in the wrong order.
  const one = RatchetSession.answer(undefined, us.us, us, second);
  assert.deepEqual([one.plain.toString(), one.used], ["hai", 79]);
  const two = RatchetSession.answer(one.session, us.us, us, first);
  assert.deepEqual([two.plain.toString(), two.used], ["một", undefined]);
});

test("both sides talk", () => {
  for (const once of [1, undefined]) {
    const [anh, ba] = [device(10), device(20)];
    const ofAnh = RatchetSession.begin(anh.us, bundle(ba, once));
    const first = ofAnh.seal(anh.us, Buffer.from("1"));
    assert.deepEqual(senderOf(first.bytes), anh.us.keys.public);
    const { session: ofBa } = RatchetSession.answer(undefined, ba.us, ba, first.bytes);
    assert.deepEqual([ofBa.registration, ofAnh.registration], [10, 20]);
    for (let turn = 0; turn < 6; turn++) {
      const said = Buffer.alloc(40, turn);
      assert.deepEqual(ofAnh.open(anh.us, ofBa.seal(ba.us, said).bytes), said);
      const [one, two] = [ofAnh.seal(anh.us, Buffer.of()), ofAnh.seal(anh.us, Buffer.of())];
      assert.equal(one.kind, "usual");
      assert.notDeepEqual(one.bytes, two.bytes);
      for (const message of [one, two]) assert.equal(ofBa.open(ba.us, message.bytes).length, 0);
    }
  }
});

test("late, out of order, and only once", () => {
  let { anh, ofAnh, ba, ofBa } = acquainted();
  const say = (text: string) => ofAnh.seal(anh.us, Buffer.from(text)).bytes;
  const early = ["a", "b", "c"].map(say);
  const answered = RatchetSession.answer(ofBa, ba.us, ba, early[2]!);
  assert.deepEqual([answered.plain.toString(), answered.used], ["c", undefined]);
  ofBa = RatchetSession.fromJSON(answered.session.toJSON());
  ofAnh.open(anh.us, ofBa.seal(ba.us, Buffer.from("?")).bytes);
  const late = ["d", "e"].map(say);
  assert.equal(ofBa.open(ba.us, late[1]!).toString(), "e");
  const again = RatchetSession.answer(ofBa, ba.us, ba, early[0]!);
  assert.equal(again.plain.toString(), "a");
  assert.equal(again.session.open(ba.us, late[0]!).toString(), "d");
  assert.throws(() => again.session.open(ba.us, late[0]!));
});

test("whatever was changed is refused and changes nothing", () => {
  const { anh, ofAnh, ba, ofBa } = acquainted();
  const back = ofBa.seal(ba.us, Buffer.from("that is it")).bytes;
  const before = ofAnh.toJSON();
  for (let at = 0; at < back.length; at++) {
    const changed = Buffer.from(back);
    changed[at]! ^= 1;
    assert.throws(() => ofAnh.open(anh.us, changed), `byte ${at}`);
    assert.throws(() => ofAnh.open(anh.us, back.subarray(0, at)));
  }
  assert.equal(ofAnh.toJSON(), before);
  assert.throws(() => ofAnh.open(ba.us, back));
  assert.equal(ofAnh.open(anh.us, back).toString(), "that is it");

  const forged = bundle(ba);
  forged.signature[3]! ^= 1;
  assert.throws(() => RatchetSession.begin(anh.us, forged));
  assert.throws(() => RatchetSession.fromJSON("{}"));
});

test("a new session leaves the old one for what is on its way", () => {
  const { anh, ofAnh, ba, ofBa } = acquainted();
  const onItsWay = ofBa.seal(ba.us, Buffer.from("old")).bytes;
  const fresh = RatchetSession.begin(anh.us, bundle(ba, 1)).after(ofAnh);
  const first = fresh.seal(anh.us, Buffer.from("new")).bytes;
  assert.equal(fresh.open(anh.us, onItsWay).toString(), "old");
  const { session, plain } = RatchetSession.answer(ofBa, ba.us, ba, first);
  assert.equal(plain.toString(), "new");
  assert.equal(fresh.open(anh.us, session.seal(ba.us, Buffer.from("ok")).bytes).toString(), "ok");
});

test("nobody can make us count for ever", () => {
  const { anh, ofAnh, ba, ofBa } = acquainted();
  ofAnh.open(anh.us, ofBa.seal(ba.us, Buffer.of()).bytes);
  for (let n = 0; n <= MOST_MISSING; n++) ofBa.seal(ba.us, Buffer.of());
  const far = ofBa.seal(ba.us, Buffer.of()).bytes;
  assert.throws(() => ofAnh.open(anh.us, far), (error) => (error as ZaloError).code === "too-large");
});
