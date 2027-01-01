# Contract with the service

Every HTTP request and every kind of WebSocket frame has a sample here: what is sent, what comes back, error codes, and what to watch out for. The types in `src/contract` are made from them.

| Folder | |
|---|---|
| `http/<service>/<name>.json` | Taken over from [Semlz](https://github.com/semi-system/semlz) by `scripts/sync-contract.ts`. Do not change them here |
| `socket/<cmd>-<sub>.json` | The same for frames: `sent` is the frame we send, `received` the one we get |
| `pages/` | Pages that the service draws for some messages, shortened |
| `client/<service>/<name>.json` | Endpoints that Semlz does not know, as they were read in the official client for computers. Only those with a date in `seen` were tried. Written by `scripts/make-client-contract.ts` |
| `overrides.json` | What a sample cannot tell: which parameters may be left out, what they usually are, and which numbers are ids |

## Reading a sample

| Part | Meaning |
|---|---|
| `what` | What it is for |
| `seen` | When a real answer was recorded; `null` if never |
| `request.params`, `sent.body` | Before they are encrypted |
| `response`, `received` | After they were decrypted. `response` is the `data` inside all envelopes |
| `errors` | Error code → meaning |

There is nothing real in them. `<text 12>` stands for a text of 12 characters, `1000000000000000012` for an id with as many digits, `1700000000123` for a time, and of addresses only the main domain and the ending are kept. Lists only keep one entry of each kind, with every field that was seen.

After a change, run `npm run generate`.
