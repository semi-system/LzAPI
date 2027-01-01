# LzAPI

An unofficial library for Zalo, for Node. It speaks the protocol of the desktop clients: messages, groups, files, calls, encrypted conversations, and older messages from the phone. [Tiếng Việt](README.vi.md)

```ts
import { Zalo } from "lzapi";
import { writeFile } from "node:fs/promises";

const zalo = await Zalo.loginWithQR({
  onCode: ({ png }) => writeFile("code.png", png), // scan it with the Zalo app
});

zalo.on("message", async (message) => {
  if (message.outgoing || message.content.kind !== "text") return;
  await zalo.messages.reply(message, `You said: ${message.content.text}`);
});
await zalo.connect();
```

> **Tried with the real service on 2026-12-31:** signing in with a QR code, reading, messages and files of every kind, boards, and settings. **Not tried yet:** calls, encrypted conversations, messages from the phone, signing in with a password, changes to friends and members, and most of `business`. The package was written after [Semlz](https://github.com/semi-system/semlz), a client that works with the service, and is tested against its fake server. Every endpoint says in its documentation whether Semlz has seen it working.
>
> Zalo does not support clients like this one. The protocol can change at any time, and **an account may be locked for using it**. Try it with an account that you can lose.

## Needs

Node 22.15 or later. ES modules; `require("lzapi")` works too. It does not run in browsers.

The package is not on npm yet. Clone this repository, build it with `npm install && npm pack`, and install the file that comes out.

## Signing in, and staying signed in

```ts
const saved = zalo.exportSession(); // plain JSON
const zalo = await Zalo.resume(saved);

zalo.on("session", (session) => save(session)); // it has changed: keep the new one
```

**Whoever has the session has the account.** Keep it like a password. The package never writes it to disk.

`Zalo.loginWithPassword` signs in with a phone number and a password. It asks `onCaptcha` if the service wants a person to read letters, and fails with `serverCode` 18077 if only a QR code will do.

An instance of `Zalo` is one account. Several of them work side by side.

## What there is

| | |
|---|---|
| `zalo.messages` | Text with styles and mentions, answers, pictures, albums, files, recordings, films, stickers, GIFs, links, contact cards; forwarding to one or many, taking back, deleting, reactions, seen, typing, translation |
| `zalo.media` | Uploading and downloading; what was said in a recording; files and links that were sent to a group; new addresses for pictures |
| `zalo.friends` | Friends, finding people, requests, blocking, own names for friends |
| `zalo.groups` | Members, roles, settings, links, invitations, those who want in |
| `zalo.boards` | Polls, notes, reminders, pinned messages |
| `zalo.conversations` | Pins, silence, labels, marks, hidden ones, messages that go away by themselves |
| `zalo.profile` | The own profile and settings, pictures, being online, devices |
| `zalo.stickers`, `zalo.quickMessages` | Packs, which ones the account has, search, GIFs and topics for them; prepared texts |
| `zalo.calls` | Calls between two and in groups, with encoded sound and pictures |
| `zalo.encrypted` | End-to-end encrypted conversations |
| `zalo.history` | Older messages from the phone, and a backup that the phone restores |
| `zalo.business` | Automatic answers, catalogues, products, bank cards. Read in the official client, and mostly not tried |
| `zalo.call(name, params)` | Any of 315 endpoints, with types. The names are those of the files in [contract](contract/README.md) |

```ts
import { group, user } from "lzapi";

await zalo.messages.sendPhoto(group("1234"), "photo.jpg", { caption: "Look" });
await zalo.messages.send(user("5678"), "Hello", { styles: [{ start: 0, length: 5, look: "b" }] });
await zalo.call("friend.sendreq", { toid: "5678", msg: "Hi" });
```

`imei`, `clientId` and what is the same every time are added when they are left out.

## Events

`message`, `old-message`, `recall`, `delete`, `reaction`, `delivered`, `seen`, `read`, `typing`, `group`, `friend`, `board`, `conversation`, `call`, `control`, `frame`, `connected`, `disconnected`, `replaced`, `expired`, `session`. Your editor shows what each one means.

- `message` also comes for what the account itself has sent, with `outgoing`.
- `old-message` is what the service still had when this device connected for the first time. A bot should not answer it.
- After a long time without a connection, a message may come a second time. Its `id` tells.

## Good to know

- **Ids are text.** Many are longer than a number of JavaScript can hold.
- **Nothing is sent twice by itself.** An error with the code `no-reply` means that it may have been done. Look before you try again.
- **Nothing is told about you by itself:** not that you have seen something, not that you are typing or online, and not that a call rings here.
- Errors are of the class `ZaloError`. Its `code` says what kind it is, and `serverCode` is the number of the service.
- Uploading files and recordings needs `connect()` first, because their address comes over the connection. So do `history`, `calls` and `encrypted`.

## Calls

Encoding and decoding is up to you: the package takes and gives Opus (16 kHz, one channel, 20 ms) and H.264 (Annex B).

```ts
zalo.on("call", async (call) => {
  call.on("sound", ({ opus }) => opus && play(opus));
  await call.accept(); // until now, whoever calls has learnt nothing
  for (const frame of greeting) call.sendSound(frame); // they wait for their turn
});

const call = await zalo.calls.start("5678");
```

Calls in groups are experimental.

## Encrypted conversations

```ts
import { FolderStore } from "lzapi";

await zalo.encrypted.use(new FolderStore("keys")); // before connect, one folder for each account
await zalo.connect();
await zalo.encrypted.begin("5678");
await zalo.messages.send(user("5678"), "Only for you");
```

From then on, whatever is sent to that person is sealed, and what cannot be sealed is refused. The folder holds secret keys that are not encrypted themselves. Losing it means that nothing sealed for this device can be opened any more. Compare `safetyCode` with the other person to know that nobody is between the two of you.

Encrypted conversations have never been tried with the real service.

## Older messages

The service keeps none for computers. The phone has them, and somebody has to agree there.

```ts
for await (const messages of zalo.history.fetch({ onStep: console.log })) keep(messages);
```

A phone with Android hands over a database, which is written to a temporary folder for a moment and read with `node:sqlite`. Node 22 warns that this module is experimental.

## Working on it

```bash
npm install
npm run check                  # types
npm test                       # everything that needs no server
cargo build --manifest-path test/server/fake/Cargo.toml
npm run test:server            # against the fake server of Semlz
```

`npm run generate` writes `src/contract` from the samples in [contract](contract/README.md). [docs/protocol](docs/protocol/README.md) describes the protocol, and [docs/not-covered.md](docs/not-covered.md) what is left out. Tests never talk to the real service.

## Licence

[Apache License 2.0](LICENSE). Not affiliated with VNG or Zalo: see [NOTICE](NOTICE).
