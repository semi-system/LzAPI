# LzAPI: design

2026-12-31. Approved and built on the same day. Where the code differs, the code and the README are right: there are two more kinds of errors (`cancelled`, `invalid`), some events have other names, and the store for encrypted conversations is given to `encrypted.use`.

"Decided" marks what the owner of the project has chosen. Everything else is a proposal of this document and can be changed.

## What it is, and why

An npm package, `lzapi`, that speaks Zalo's protocol for desktop clients. It is to be imported into later projects that have to do with Zalo, with the full set of functions, because the packages that exist today lack much of what Semlz can already do. (Decided)

The knowledge comes from Semlz: its `contract` (225 HTTP endpoints, 23 kinds of socket frames), `docs/protocol`, and the Rust crates that already work.

## Goals

- `npm install lzapi`, and it runs wherever Node does. No compiler, no native module, no Semlz.
- Every endpoint that is known and alive can be called, with types.
- What Semlz can do is there as ready-made functions: signing in, messages, files, people, groups, calls, encrypted conversations, history from the phone.
- Whoever uses it can see which parts were seen working with the real service and which were not.

## Not goals

- Browsers. Cookies and the required headers cannot be set there.
- The API of the phone app. It needs the session of a phone.
- Encoding or decoding sound and pictures of calls. The package carries encoded packets.
- A database of messages, or an interface.

## What would make it a failure

- Ids that are silently wrong.
- A message sent twice because of a retry.
- Something that tells others about the user (online, seen, typing) without being asked to.
- Personal data from recordings in the package.

## Approaches

| | For | Against |
|---|---|---|
| **A. TypeScript only (decided)** | Installs anywhere, easy to debug, full types | A change of the protocol has to be made in Semlz and here |
| B. The Rust core as a native module | One implementation | A build for every system; `im-chat` brings the database of Semlz along, so the core would have to be split first |
| C. TypeScript, with the ciphers as WASM from Rust | Reuses the part where mistakes are easiest | Needs Rust to change it, and ties the package to the Semlz repository |

The risk of A is that the second implementation differs from the first. Testing against the fake server and the test vectors of Semlz is the answer to that (see Tests).

## How it is used

```ts
import { Zalo } from "lzapi";

const zalo = await Zalo.loginWithQR({ onCode: (code) => show(code.png) });
await save(zalo.exportSession());                 // later: Zalo.resume(saved)

zalo.on("message", (m) => {
  if (m.kind === "text") zalo.messages.reply(m, "Hello");
});
await zalo.connect();

await zalo.call("friend.sendreq", { toid, msg });  // any endpoint
```

Two layers:

1. **`zalo.call(name, params)`** reaches every endpoint of the contract. `name` is the name of its sample file, such as `friend.sendreq` or `group.getmg-v2`. Parameters and answers have generated types. `imei` is filled in when the endpoint wants it and it was left out; so is `clientId`, except in endpoints that send pieces of something, where the caller has to keep it the same.
2. **Ready-made functions**, grouped: `messages`, `media`, `friends`, `groups`, `boards`, `conversations`, `stickers`, `profile`, `calls`, `encrypted`, `history`. They return cleaned objects with fields that are certain to be there.

An instance of `Zalo` is one account. Nothing is global, so several accounts work side by side.

## Parts

Lower parts know nothing of higher ones.

| Folder | Does | Follows |
|---|---|---|
| `src/crypto` | Ciphers, signatures, frames, Double Ratchet, transfer. No I/O | `im-crypto` |
| `src/net` | HTTP envelope, cookies, trusted hosts, socket frames | `im-transport` |
| `src/contract` | Generated: table of endpoints, and types | `contract/` |
| `src/auth` | QR code, password, forgotten password, details of the session | `im-auth` |
| `src/realtime` | Connection, queues, heartbeat, events | `im-chat/realtime.rs` |
| `src/features/*` | The ready-made functions | `im-chat`, `im-contacts`, `im-media` |
| `src/call` | Relay, RTP, RTCP, order of packets | `im-call` |

## The contract, and types from it

- The samples stay the source. `scripts/sync-contract.ts` copies `contract/` from a checkout of Semlz into this repository, and `scripts/generate.ts` writes the table and the types. The generated code is committed, and CI checks that it is up to date.
- The samples themselves are not in the npm package.
- A sample shows which fields exist, not which are required. So:
  - Parameters are required, unless `contract/overrides.json` says otherwise. That file is filled in by reading the Rust code that sends them.
  - All fields of an answer are optional in the layer of `call`. The ready-made functions check them.
- Every endpoint has a `seen` date or `null`. `null` becomes `@experimental Never seen working with the real service` in the documentation of its type.
- Endpoints that cannot be undone, such as deleting a whole conversation, say so in the same place.

### Endpoints that the contract lacks

72 endpoints of the PC client are not in the contract. They come in by this rule:

- answers 404: left out;
- an older version of one that is there: left out;
- the rest: added with the fields known from the client, and `seen: null`.

## Large numbers

Ids are longer than 2^53, and the service sends some of them as bare numbers (`destId`, `uidFrom`, `qmsgOwner`). `JSON.parse` would change them without an error.

- Reading: integers that a JavaScript number cannot hold exactly become text, by means of the source text that `JSON.parse` gives its reviver. The generated types say `string | number` for such fields. Ready-made functions always return ids as text.
- Sending: where the sample has a number, an id given as text is written as a bare number, with `JSON.rawJSON`.
- JSON inside of text (`params`, `data`) goes through the same functions.

## Requests

Rules from `docs/protocol/envelope.md`, kept as they are:

- The next host is tried only when the server cannot have acted on the request, or after HTTP 404. A request that may have arrived is never repeated.
- An answer is unwrapped layer by layer, and each `error_code` is looked at.
- Cookies go only to trusted domains over HTTPS. Files are fetched without cookies.
- `type` 23 and `client_version` 690 by default; both can be changed in the options.

Errors are of one class, `ZaloError`, with `code`: `offline`, `no-reply`, `session-expired`, `rate-limited`, `rejected`, `protocol`, `blocked-host`, `too-large`. `serverCode` has the number of the service, and `retryAfterMs` the time to wait if it is known. `no-reply` means that it may have been done.

## Session

- `exportSession()` gives plain JSON: cookies, device id, keys, places in the queues. Whoever has it has the account, and the documentation says so clearly. The package itself never writes it to disk.
- An event `session` tells when it has changed and should be saved again.
- Encrypted conversations need more, and need it saved before a message goes out. They take a `store` with `get`, `set` and `delete`. One in memory and one in a folder are included.
- The device id is made once and kept, as a new one looks like a new computer.

## Events

`message`, `recall`, `delete`, `reaction`, `seen`, `delivered`, `typing`, `group`, `board`, `conversation`, `call`, `connected`, `disconnected`, `replaced` (opened somewhere else), `expired`, `session`, and `unknown` with whatever was not recognised.

- Connecting, pulling the queues, the heartbeat and coming back follow `docs/protocol/realtime.md`, with the wait of 60 seconds after `replaced`.
- The same message arrives several times. The rules of `messages.md` decide what is a duplicate; the last 5,000 ids are kept in memory.
- Nothing about the user is told on its own: `messages.markSeen`, `messages.typing` and the endpoints about being online are only sent when called.

## Calls

Signalling, the relay, RTP, reports and the order of packets, for two people and for groups. The caller gives Opus frames of 20 ms at 16 kHz and H.264 in the form of Annex B, and gets the same. Nothing is sent to a relay before a call is picked up, and never to an address that is not on the internet. Calls in groups are experimental, because they were never tried with the service.

## What it is built with

- TypeScript, ES modules only. `require` works too on the supported versions of Node.
- Node 22.15 or later, for zstd. Its own modules cover AES, HKDF, RSA, X25519, zstd and SQLite.
- Runtime dependencies, all MIT: `ws` (the WebSocket of Node has no documented way to send cookies), `@noble/curves` (the signatures of encrypted conversations), `xz-decompress` (history from Android), and something small to draw QR codes. Others only with a reason.
- `tsc` builds it, and `node --test` runs the tests.
- Apache-2.0, like Semlz. Other libraries were only compared by their lists of functions; none of their code is used.

Node is not installed on this computer. It goes into WSL, where the other tools are.

## Tests

1. **Vectors:** the known values from the tests of `im-crypto`.
2. **Contract:** every sample goes through the parsers, and a request built by a ready-made function has the form of its sample.
3. **From end to end:** against `im-testserver`, which has users, queues, a phone, encrypted conversations and a relay. It is a library without a program, so `test/server` gets a small Rust program around it that takes commands over a local port. It needs Rust, so these tests are a command of their own. The hosts of the test server are allowed only through an internal option.
4. **With the real service:** never automatic. Only with the test account, from a numbered list that was approved before, and deleting only what the test itself has created. What works gets a `seen` date.

## Order

Each step ends with something that can be used, and has a plan of its own.

1. **Core:** ciphers, requests, the generated contract with `call` for all 225 endpoints, signing in, socket, and sending and receiving messages of every usual kind, with uploads.
2. **All the rest of daily use:** friends, groups, boards, polls, reminders, conversations, labels, stickers, profile, quick messages, translation, words of voice messages; and the missing endpoints of the PC client.
3. **Encrypted conversations, and history from the phone,** both ways, and the backup to the phone.
4. **Calls.**
5. **Business functions:** automatic answers, product catalogues, bank cards, list of devices. Neither the contract nor the list of the PC client has them, so they have to be researched first, and only from the official client.

## Where it lives

A git repository of its own in `LzAPI`. `package.json` has `private: true`, and nothing goes to npm or GitHub until the owner says so. Code, comments and documentation are in English, with a README in Vietnamese as well.

The documentation says that the package is unofficial, that Zalo can change the protocol at any time, and that an account may be locked for using it.

## Left to the builder

Names of files and functions within the parts, the layout of the generated code, the library for QR codes, and how the test program takes its commands.
