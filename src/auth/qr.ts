import { crc32, deflateSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import { encode } from "uqr";
import { ZaloError, malformed } from "../errors.ts";
import { type Loose, numberOf, parseJson, textOf } from "../json.ts";
import type { HttpClient } from "../net/http.ts";
import { parseUrl } from "../net/hosts.ts";
import type { Session } from "../net/session.ts";
import { SESSION_COOKIE, askSigned, refresh } from "./signed.ts";

const POLL_PAUSE = 800;
const SETTLE_PAUSE = 450;
const DEFAULT_LIFETIME_S = 180;
/** How often a code is renewed for someone who does not scan. */
const MAX_RENEWALS = 5;
const RENEWAL_PAUSE = 2000;
/** So many answers in a row that nobody can be waiting for this code any more. */
const DEAD_AFTER = 3;

export interface QrCode {
  /** A picture to show. */
  png: Buffer;
  expiresAt: Date;
  /** The code has changed, perhaps after a scan, so this one has to be scanned as well. */
  again: boolean;
}

export interface QrLoginOptions {
  /** Show this code. It may be called several times: only the last one is good. */
  onCode(code: QrCode): void;
  /** Somebody has scanned it, and has to confirm on the phone now. */
  onScanned?(who: { name: string; avatar: string }): void;
  signal?: AbortSignal;
}

interface Code {
  png: Buffer;
  scan: URL;
  confirm: URL;
  lifetimeMs: number;
}

type Poll =
  | { is: "pending" | "confirmed" | "outdated" | "not-waiting" | "declined" }
  | { is: "scanned"; name: string; avatar: string }
  | { is: "replaced"; code: Code };

/** One attempt, from asking for a code to a session that can be used. */
export async function loginWithQr(http: HttpClient, session: Session, options: QrLoginOptions): Promise<Loose> {
  const { signal } = options;
  const pause = (ms: number) => sleep(ms, undefined, signal ? { signal } : {}).catch(cancelled);
  const show = (code: Code, again: boolean) => {
    const until = Date.now() + code.lifetimeMs;
    options.onCode({ png: code.png, expiresAt: new Date(until), again });
    return until;
  };
  let code = await requestCode(http, session);
  let deadline = show(code, false);
  let scanned = false;
  let renewals = 0;
  let unanswered = 0;
  while (true) {
    if (signal?.aborted) cancelled();
    const left = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    let answer = await poll(http, session, scanned ? code.confirm : code.scan, scanned, signal ? AbortSignal.any([left, signal]) : left);
    if (signal?.aborted) cancelled();
    if (answer.is === "confirmed") break;
    if (Date.now() >= deadline) throw new ZaloError("cancelled", "nobody confirmed the code in time");
    if (answer.is === "not-waiting") answer = ++unanswered >= DEAD_AFTER ? { is: "outdated" } : { is: "pending" };
    else unanswered = 0;
    switch (answer.is) {
      case "pending":
        await pause(POLL_PAUSE);
        break;
      case "scanned":
        scanned = true;
        options.onScanned?.({ name: answer.name, avatar: answer.avatar });
        break;
      case "replaced":
        // Asking for a code of our own would make the next scan change it again, and so on for ever.
        scanned = false;
        code = answer.code;
        deadline = show(code, true);
        break;
      case "outdated":
        if (++renewals > MAX_RENEWALS) throw new ZaloError("cancelled", "nobody scanned the code");
        unanswered = 0;
        scanned = false;
        await pause(RENEWAL_PAUSE);
        code = await requestCode(http, session);
        deadline = show(code, true);
        break;
      default:
        throw new ZaloError("cancelled", "the code was declined on the phone");
    }
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await refresh(http, session);
    } catch (error) {
      // The server may need a moment before it knows a session that was just confirmed.
      if (!(error instanceof ZaloError) || error.serverCode !== 102 || attempt >= 3) throw error;
      await pause(SETTLE_PAUSE * attempt);
    }
  }
}

function cancelled(): never {
  throw new ZaloError("cancelled", "signing in was given up");
}

async function requestCode(http: HttpClient, session: Session): Promise<Code> {
  const data = await askSigned(http, session, "/api/login/reqqr", {
    language: "vi",
    client_time: Math.floor(Date.now() / 1000),
    imei: session.device.id,
    computer_name: session.profile.computerName,
    logged_uids: "",
    self_g: 0,
    qr_form: 0,
  });
  const code = readCode(http, data);
  if (!code) throw malformed("the service gave no usable code");
  return code;
}

function readCode(http: HttpClient, data: Loose): Code | undefined {
  const url = (name: string) => {
    const url = parseUrl(data?.[name]);
    return url && http.trusts(url) ? url : undefined;
  };
  const [scan, confirm] = [url("chk_wait_scan"), url("chk_wait_cfirm")];
  const given = Buffer.from(textOf(data?.base64_qr) ?? "", "base64");
  const token = textOf(data?.ntk);
  const png = given.length > 0 ? given : token ? drawCode(token) : undefined;
  if (!scan || !confirm || !png) return undefined;
  return { png, scan, confirm, lifetimeMs: (numberOf(data.qr_timeout) ?? DEFAULT_LIFETIME_S) * 1000 };
}

/** See the table in docs/protocol/login.md. */
async function poll(http: HttpClient, session: Session, url: URL, scanned: boolean, signal: AbortSignal): Promise<Poll> {
  let reply;
  try {
    reply = await http.get(url, session.cookies, { patient: true, signal });
  } catch (error) {
    // The server may hold the request for long, and a short outage is no reason to start over.
    const code = (error as ZaloError).code;
    return { is: code === "offline" || code === "no-reply" ? "pending" : "declined" };
  }
  session.cookies.absorb(reply.headers["set-cookie"]);
  if (reply.status === 408 || reply.status >= 500) return { is: "pending" };
  let answer: Loose;
  try {
    answer = parseJson(reply.body);
  } catch {
    return { is: "pending" };
  }
  const data = answer?.data;
  const code = numberOf(answer?.error_code);
  const cookie = textOf(data?.[SESSION_COOKIE]);
  if (cookie) session.cookies.set(SESSION_COOKIE, cookie);
  if (code === -20 || (textOf(data?.chk_wait_scan) && (textOf(data?.ntk) || textOf(data?.base64_qr)))) {
    const next = readCode(http, data);
    return next ? { is: "replaced", code: next } : { is: "outdated" };
  }
  if (session.cookies.has(SESSION_COOKIE) && (code === 0 || (data?.uid ?? null) !== null)) return { is: "confirmed" };
  if (code === 0 && !scanned && typeof data === "object" && data !== null) {
    return { is: "scanned", name: textOf(data.display_name) ?? "", avatar: textOf(data.avatar) ?? "" };
  }
  if (code === 18010 && !scanned) return { is: "outdated" };
  if (code === 18012 && !scanned) return { is: "not-waiting" };
  if (code === 0 || code === 8 || code === 18012) return { is: "pending" };
  const words = String(answer?.error_message ?? "").toLowerCase();
  return { is: !words || words.includes("wait") || words.includes("chờ") ? "pending" : "declined" };
}

/** A code that replaces another one usually comes without a picture. */
export function drawCode(token: string): Buffer {
  const { data, size } = encode(`http://zaloapp.com/qr/l?tk=${token}`, { ecc: "M", border: 4 });
  const scale = 8;
  const rows: Buffer[] = [];
  for (const line of data) {
    const row = Buffer.alloc(1 + size * scale); // Begins with the kind of filter, which is none.
    line.forEach((black, at) => row.fill(black ? 0 : 255, 1 + at * scale, 1 + (at + 1) * scale));
    for (let n = 0; n < scale; n++) rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size * scale, 0);
  header.writeUInt32BE(size * scale, 4);
  header.set([8, 0, 0, 0, 0], 8); // Eight bits of grey.
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

function chunk(kind: string, body: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(kind, "latin1"), body]);
  const ends = Buffer.alloc(8);
  ends.writeUInt32BE(body.length, 0);
  ends.writeUInt32BE(crc32(named), 4);
  return Buffer.concat([ends.subarray(0, 4), named, ends.subarray(4)]);
}
