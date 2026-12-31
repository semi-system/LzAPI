import assert from "node:assert/strict";
import { createCipheriv, createPublicKey, publicEncrypt, constants, createHash } from "node:crypto";
import { deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import { test } from "node:test";
import { ArchiveKey } from "../src/crypto/archive.ts";
import { openFile, putTogether, sealFile, takeApart } from "../src/crypto/attached.ts";
import { BackupKey } from "../src/crypto/backup.ts";
import { KeyPair, isSignedBy, signWith } from "../src/crypto/curve.ts";
import { MAX_INFLATED, openFrame } from "../src/crypto/frame.ts";
import { derive, sealChaCha } from "../src/crypto/kdf.ts";
import { bytesField, fields, numberField } from "../src/crypto/records.ts";
import { RequestCipher, SessionKey, randomSalt, sealPassword, sign } from "../src/crypto/request.ts";
import { TransferSession, eightBytes, marks, pieces, sessionId } from "../src/crypto/transfer.ts";
import type { ZaloError } from "../src/errors.ts";

const code = (expected: string) => (error: unknown) => (error as ZaloError).code === expected;

// The expected values are those of the tests of Semlz, which were computed with OpenSSL and Python.
const SESSION_KEY = "AAECAwQFBgcICQoLDA0ODw==";
const cipher = () => RequestCipher.create(23, "device-0001", 1_766_700_000_000, "0a1b2c3d4e");

test("requests before signing in", () => {
  assert.equal(cipher().requester, "41E17AEBD881E206712820F0A19C3FFD64C69DB94988BFDB8152E18A3397B4EB");
  assert.equal(cipher().seal('{"language":"vi"}'), "ZC2IrGVGiwqMc8IK0HWz6rZiYYSTwSmTVudylnmh3kQ=");
  assert.equal(new RequestCipher(cipher().requester, cipher().nonce).open(cipher().seal("{}")).toString(), "{}");
  assert.match(RequestCipher.randomNonce(), /^[0-9a-f]{12}$/);
});

test("signatures do not depend on the order of the fields", () => {
  const params = { type: "23", imei: "device-0001", computer_name: "PC", client_version: "690" };
  assert.equal(sign("getserverinfo", params), "1d1b829141921b031167bcac98db7fb4");
});

test("requests of a session", () => {
  const key = new SessionKey(SESSION_KEY);
  const sealed = "jGs09498lMxCKa3/4Lc+6uRI2Ey+uDuC+wG//N/oyIk=";
  assert.equal(key.seal('{"message":"Xin chào"}'), sealed);
  assert.equal(key.open(sealed).toString(), '{"message":"Xin chào"}');
  for (const text of ["", "not base64!", "AAAA", "AAAAAAAAAAAAAAAAAAAAAAA="]) assert.throws(() => key.open(text), code("protocol"));
  for (const size of [0, 15, 17, 24, 33]) assert.throws(() => new SessionKey(Buffer.alloc(size).toString("base64")));
});

test("passwords", () => {
  const device = "00000000-0000-4000-8000-000000000000-0123456789abcdef0123456789abcdef";
  assert.equal(sealPassword("0900000001", device, "a1b2c3d4", "Mật khẩu 9!"), "bObmz6QXmva3nD2/HfP2rjrSswSRyZ7BS3hU4DYefRE=");
  assert.equal(randomSalt().length, 8);
});

function frame(key: Buffer, plain: Uint8Array): Buffer {
  const [iv, beside] = [Buffer.alloc(16, 3), Buffer.alloc(16, 4)];
  const cipher = createCipheriv(key.length === 16 ? "aes-128-gcm" : "aes-256-gcm", key, iv);
  cipher.setAAD(beside);
  return Buffer.concat([iv, beside, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

test("every kind of frame", () => {
  const body = Buffer.from('{"data":{"msgs":[]},"chữ":"ạ"}');
  assert.deepEqual(openFrame(undefined, 0, body.toString()), body);
  for (const pack of [gzipSync, deflateSync, deflateRawSync]) assert.deepEqual(openFrame(undefined, 1, pack(body).toString("base64")), body);
  for (const key of [Buffer.alloc(16, 5), Buffer.alloc(32, 5)]) {
    assert.deepEqual(openFrame(key, 2, frame(key, gzipSync(body)).toString("base64")), body);
    assert.deepEqual(openFrame(key, 3, encodeURIComponent(frame(key, body).toString("base64"))), body);
  }
});

test("damaged frames", () => {
  const key = Buffer.alloc(16, 5);
  const sealed = frame(key, Buffer.from('{"a":1}'));
  for (let at = 0; at < sealed.length; at++) {
    const damaged = Buffer.from(sealed);
    damaged[at]! ^= 1;
    assert.throws(() => openFrame(key, 3, damaged.toString("base64")), code("protocol"));
  }
  assert.throws(() => openFrame(undefined, 2, "AAAA"), /before its key/);
  assert.throws(() => openFrame(key, 9, "{}"), /unknown encryption scheme/);
  assert.throws(() => openFrame(undefined, 1, Buffer.from("not compressed").toString("base64")), code("protocol"));
  const bomb = gzipSync(Buffer.alloc(MAX_INFLATED + 1)).toString("base64");
  assert.throws(() => openFrame(undefined, 1, bomb), code("too-large"));
});

test("signatures with keys for agreements", () => {
  for (let round = 0; round < 8; round++) {
    const key = KeyPair.random();
    const signature = signWith(key, Buffer.from("chào"));
    assert.ok(isSignedBy(key.bare, Buffer.from("chào"), signature));
    assert.ok(!isSignedBy(key.bare, Buffer.from("chao"), signature));
    assert.ok(!isSignedBy(KeyPair.random().bare, Buffer.from("chào"), signature));
    signature[round * 8]! ^= 4;
    assert.ok(!isSignedBy(key.bare, Buffer.from("chào"), signature));
  }
  assert.throws(() => KeyPair.random().agree(Buffer.alloc(32)), code("protocol"));
});

test("records", () => {
  const large = 0xffff_ffff_ffff_fffen;
  const record = Buffer.concat([numberField(7, large), bytesField(20, "ạ"), numberField(1, 0)]);
  assert.deepEqual(fields(record), [[7, large], [20, Buffer.from("ạ")], [1, 0n]]);
  for (let end = 1; end < record.length; end++) {
    try {
      fields(record.subarray(0, end));
    } catch (error) {
      assert.ok(code("protocol")(error));
    }
  }
});

/** The side of the phone. */
function beginAsPhone(ours: Buffer, once: Buffer, extra: string) {
  const [me, fleeting] = [new KeyPair(Buffer.alloc(32, 3)), new KeyPair(Buffer.alloc(32, 4))];
  const number = 0x1234_5678_9abc_def0n;
  const id = sessionId(me.bare, ours, once);
  const [first, second] = marks(number);
  const secret = createHash("sha256").update(me.agree(once)).update(me.agree(ours)).update(fleeting.agree(once)).digest();
  const wrap = derive(Buffer.alloc(32), secret, Buffer.concat([Buffer.of(1), me.bare, ours, once, fleeting.bare, first]));
  const [salt, seed] = [Buffer.alloc(32, 5), Buffer.alloc(32, 6)];
  const seedPart = Buffer.concat([salt, Buffer.of(1), fleeting.bare, sealChaCha(wrap, seed, Buffer.from("\x01ZaloTrustedSync"))]);
  const key = derive(salt, seed, "ZaloSyncKey");
  const piece = Buffer.concat([
    bytesField(1, id),
    bytesField(2, seedPart),
    bytesField(3, signWith(me, Buffer.concat([Buffer.of(6, 3), eightBytes(number), seedPart]))),
    bytesField(4, me.public),
    bytesField(5, sealChaCha(key, Buffer.from(extra), Buffer.concat([id, second, Buffer.of(1)]))),
    numberField(6, 1),
    numberField(7, number),
  ]);
  const write = (message: string) => {
    const salt = Buffer.alloc(32, 8);
    const beside = Buffer.concat([id, eightBytes(number), Buffer.of(1), salt]);
    return Buffer.concat([salt, sealChaCha(derive(salt, key, "ZaloSyncMsgSecure"), Buffer.from(message), beside)]);
  };
  return { piece, write };
}

test("history from a phone", () => {
  const [ours, once] = [KeyPair.random(), KeyPair.random()];
  const phone = beginAsPhone(ours.bare, once.bare, "extra");
  const { session, extra } = TransferSession.open(phone.piece, ours, once);
  assert.equal(extra.toString(), "extra");
  assert.equal(session.read(phone.write("tin nhắn")).toString(), "tin nhắn");
  assert.throws(() => TransferSession.open(phone.piece, ours, ours), code("protocol"));
  const file = Buffer.from([2, 0, 0, 0, 7, 8, 0, 0, 0, 0]);
  assert.deepEqual(pieces(file), [Buffer.from([7, 8]), Buffer.alloc(0)]);
  assert.throws(() => pieces(file.subarray(0, 5)), code("protocol"));
});

test("backup for a phone", () => {
  const salt = BackupKey.randomSalt();
  const key = new BackupKey(Buffer.from("nonce"), salt);
  assert.equal(new BackupKey(Buffer.from("nonce"), salt).open(key.seal(Buffer.from("a"))).toString(), "a");
  assert.throws(() => new BackupKey(Buffer.from("other"), salt).open(key.seal(Buffer.from("a"))), code("protocol"));
});

test("files of encrypted conversations", () => {
  const plain = Buffer.alloc(10_000, "ảnh");
  const { bytes, key } = sealFile(plain);
  const address = putTogether("https://x.zdn.vn/x.jpg", key);
  assert.deepEqual(takeApart(address), { address: "https://x.zdn.vn/x.jpg", key });
  assert.deepEqual(openFile(bytes, key), plain);
  bytes[9]! ^= 1;
  assert.throws(() => openFile(bytes, key), code("protocol"));
  assert.equal(takeApart("https://x.zdn.vn/x.jpg"), undefined);

  // In blocks of 4096, each by itself; the end is not sealed.
  const secret = Buffer.alloc(48, 9);
  const seal = (block: Buffer) => createCipheriv("aes-256-ctr", secret.subarray(0, 32), secret.subarray(32)).update(block);
  const sealed = Buffer.concat([seal(plain.subarray(0, 4096)), seal(plain.subarray(4096, 8192)), plain.subarray(8192)]);
  assert.deepEqual(openFile(sealed, `${secret.toString("base64")}&version=2`), plain);
});

/** "một" and then 70,000 times "b", packed by xz. */
const PACKED = "/Td6WFoAAATm1rRGBMBb9aIEIQEQAAAAAAAAAGeCPzzhEXQAU10ANrhTaZO+l3k8AO0i3h2oDeFvDU1iok9WbxLNN0ZSv2vNVTrEcrrwGI7CGkvr4PjsCDPWDupDt1JGDswf9ds0yKzxHsEu9XE3jqvIyYx3LiZeAAAAAE2z/lI+2ZPUAAF39aIEAADbT821scRn+wIAAAAABFla";

test("archive from a phone with Android", async () => {
  const key = ArchiveKey.fromText((await ArchiveKey.random()).toText());
  const number = (value: number) => Buffer.from(value.toString(16).padStart(8, "0"), "hex");
  const names = [["1.db", 5], ["group_2.db", 70_000]] as const;
  const plain = Buffer.concat([
    Buffer.from("ZDB4.0\0"),
    Buffer.alloc(7, 7),
    number(2),
    ...names.flatMap(([name, size]) => [number(name.length), Buffer.from(name), number(size)]),
    Buffer.from(PACKED, "base64"),
    Buffer.alloc(5), // Phones leave some bytes behind the end.
  ]);
  const secret = Buffer.alloc(16, 0x5a);
  const whole = plain.length - (plain.length % 16);
  const cipher = createCipheriv("aes-256-cbc", secret.toString("hex").toUpperCase(), Buffer.alloc(16)).setAutoPadding(false);
  const file = Buffer.concat([cipher.update(plain.subarray(0, whole)), plain.subarray(whole)]);
  const publicKey = createPublicKey({ key: Buffer.from(key.public, "base64"), format: "der", type: "spki" });
  const sealed = publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_PADDING }, secret).toString("base64");
  const sum = createHash("md5").update(file).digest("hex");

  const archive = key.open(sealed, sum, file);
  assert.deepEqual(archive.files.map(({ name }) => name), ["1.db", "group_2.db"]);
  const files = [];
  for await (const file of archive.unpack()) files.push(file);
  assert.equal(files[0]!.bytes.toString(), "một");
  assert.deepEqual(files[1]!.bytes, Buffer.alloc(70_000, "b"));
  await assert.rejects(async () => { for await (const _ of archive.unpack(100)); }, code("too-large"));
  assert.throws(() => key.open(sealed, "0".repeat(32), file), code("protocol"));
});
