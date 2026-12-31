/** Keeps an account in step with the service. See docs/protocol/realtime.md. */

import { ZaloError } from "../errors.ts";
import { type Loose, idOf, isTrue, listOf, numberOf, unfold } from "../json.ts";
import { SESSION_OVER, refusal } from "../net/envelope.ts";
import { type Frame, FrameCodec, encodeFrame } from "../net/frames.ts";
import type { HttpClient, Socket } from "../net/http.ts";
import type { Cursor, Session } from "../net/session.ts";

const GREETING = 1;
const OPENED_ELSEWHERE = 3000;
const HEARTBEAT = [2, 1] as const;
const HEARTBEAT_MS = 90_000;
const PUSHED_ASIDE_MS = 60_000;
/** Queues of reactions have a beginning of their own. */
const OLD_REACTIONS = [610, 611];
const CHECK_MS = 5_000;
const PING_AFTER_MS = 30_000;
const DEAD_AFTER_MS = 75_000;
/** How much more than expected may pass between two looks at the clock. */
const SLEEP_JUMP_MS = 15_000;
const STABLE_AFTER_MS = 10_000;
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;
const MAX_PAGES = 150;
/** The cursor of a queue that has been read and had nothing in it. */
const EMPTY = "0";

export type LinkEnd = "lost" | "woke" | "elsewhere" | "expired" | "closed";

export type Arrival = "pushed" | "missed" | "history";

export interface LinkEvents {
  online(): void;
  /** `retryMs` is missing if it does not try again. */
  offline(why: LinkEnd, retryMs: number | undefined): void;
  /**
   * Called for one frame after the other. `pushed` came by itself, `missed` was asked for, and `history` was there before
   * the first connection ever.
   */
  frame(frame: Frame, how: Arrival): void | Promise<void>;
  /** Up to where the queues were read has changed. */
  moved(): void;
}

interface Pull {
  pages: number;
  history: boolean;
}

interface Asked {
  resolve(data: Loose): void;
  reject(error: ZaloError): void;
  timer: NodeJS.Timeout;
}

export class Link {
  readonly #http: HttpClient;
  readonly #session: Session;
  readonly #events: LinkEvents;
  readonly #asked = new Map<string, Asked>();
  #outbox: Buffer[] = [];
  #socket: Socket | undefined;
  #isOnline = false;
  #running: AbortController | undefined;
  #requests = 0;

  constructor(http: HttpClient, session: Session, events: LinkEvents) {
    this.#http = http;
    this.#session = session;
    this.#events = events;
  }

  get isOnline(): boolean {
    return this.#isOnline;
  }

  get isRunning(): boolean {
    return this.#running !== undefined;
  }

  start(): void {
    if (this.#running) return;
    this.#running = new AbortController();
    void this.#run(this.#running.signal);
  }

  stop(): void {
    this.#running?.abort();
    this.#running = undefined;
    this.#isOnline = false;
    this.#socket = undefined;
    this.#outbox = [];
    for (const [name, asked] of this.#asked) {
      clearTimeout(asked.timer);
      this.#asked.delete(name);
      asked.reject(new ZaloError("cancelled", "the connection was closed"));
    }
  }

  /** Waits for a connection if there is none. */
  send(cmd: number, sub: number, body: unknown): void {
    const bytes = encodeFrame(cmd, sub, body);
    if (this.#isOnline) this.#socket!.send(bytes);
    else this.#outbox.push(bytes);
  }

  /** Tells the service something without waiting for what it says. */
  tell(cmd: number, data: unknown): void {
    this.send(cmd, 0, { reqId: `tell_${cmd}`, data });
  }

  /** Asks the service something and waits for what it says. */
  ask(cmd: number, data: unknown, patienceMs = 20_000): Promise<Loose> {
    if (!this.#running) return Promise.reject(new ZaloError("invalid", "connect first"));
    const reqId = `req_${cmd}_${this.#requests++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#asked.delete(reqId);
        reject(new ZaloError("no-reply", `no answer to ${cmd} in time`));
      }, patienceMs);
      this.#asked.set(reqId, { resolve, reject, timer });
      this.send(cmd, 0, data === undefined ? { reqId } : { reqId, data });
    });
  }

  /** Whether somebody has waited for this. */
  #hear(body: Loose): boolean {
    if (this.#asked.size === 0) return false;
    const data = unfold(body?.data);
    const asked = typeof data?.reqId === "string" ? this.#asked.get(data.reqId) : undefined;
    if (!asked) return false;
    this.#asked.delete(data.reqId);
    clearTimeout(asked.timer);
    const code = [body.error_code, data.err, data.data?.err].map(numberOf).find((code) => code !== undefined && code !== 0);
    if (code === undefined) asked.resolve(data);
    else asked.reject(refusal(code, body.error_message));
    return true;
  }

  async #run(signal: AbortSignal): Promise<void> {
    let wait = FIRST_WAIT_MS;
    for (let attempt = 0; !signal.aborted; attempt++) {
      const { end, onlineMs } = await this.#connect(attempt, signal);
      // Then there may be another connection already.
      if (signal.aborted) return this.#events.offline("closed", undefined);
      this.#isOnline = false;
      this.#socket = undefined;
      if (end === "expired") {
        this.#running = undefined;
        return this.#events.offline(end, undefined);
      }
      if (onlineMs >= STABLE_AFTER_MS) wait = FIRST_WAIT_MS;
      let pause = 0;
      // Coming back at once would only push the other one aside, and so on for ever.
      if (end === "elsewhere") pause = PUSHED_ASIDE_MS;
      else if (end === "lost") {
        // Half of it by chance, so that many clients that lose the same server do not all return at once.
        pause = wait * (0.5 + Math.random() / 2);
        wait = Math.min(wait * 2, LONGEST_WAIT_MS);
      }
      this.#events.offline(end, pause);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, pause);
        signal.addEventListener("abort", done, { once: true });
        function done() {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        }
      });
    }
  }

  /** Returns why the connection ended, and for how long it had been working. */
  #connect(attempt: number, signal: AbortSignal): Promise<{ end: LinkEnd; onlineMs: number }> {
    const { sockets, profile, cookies } = this.#session;
    const url = new URL(sockets[attempt % sockets.length]!);
    if (url.pathname === "") url.pathname = "/";
    url.searchParams.append("zpw_ver", String(profile.version));
    url.searchParams.append("zpw_type", String(profile.type));
    url.searchParams.append("t", String(Date.now()));
    const socket = this.#http.openSocket(url, cookies);
    this.#socket = socket;
    const codec = new FrameCodec();
    const pulls = new Map<string, Pull>();
    return new Promise((resolve) => {
      let onlineSince: number | undefined;
      let heard = performance.now();
      let pinged = heard;
      let looked = { wall: Date.now(), steady: heard };
      let heartbeat: NodeJS.Timeout | undefined;
      let work = Promise.resolve();
      const finish = (end: LinkEnd) => {
        clearInterval(heartbeat);
        clearInterval(check);
        signal.removeEventListener("abort", abort);
        socket.removeAllListeners();
        socket.on("error", () => {});
        socket.terminate();
        // What has arrived is still dealt with before the next connection.
        void work.then(() => resolve({ end, onlineMs: onlineSince === undefined ? 0 : performance.now() - onlineSince }));
      };
      const abort = () => finish("closed");
      const beat = (ms: number) => {
        clearInterval(heartbeat);
        heartbeat = setInterval(() => socket.readyState === socket.OPEN && socket.send(encodeFrame(...HEARTBEAT, { eventId: Date.now() })), ms);
      };
      const check = setInterval(() => {
        const now = performance.now();
        const passed = { wall: Date.now() - looked.wall, steady: now - looked.steady };
        looked = { wall: Date.now(), steady: now };
        // The computer was asleep: the connection is gone, but the network is probably fine.
        if (passed.wall > passed.steady + SLEEP_JUMP_MS || passed.steady > CHECK_MS + SLEEP_JUMP_MS + DEAD_AFTER_MS) return finish("woke");
        if (now - heard >= DEAD_AFTER_MS) return finish("lost");
        if (now - heard >= PING_AFTER_MS && now - pinged >= PING_AFTER_MS && socket.readyState === socket.OPEN) {
          pinged = now;
          socket.ping();
        }
      }, CHECK_MS);
      signal.addEventListener("abort", abort, { once: true });
      const alive = () => (heard = performance.now());
      socket.on("open", alive);
      socket.on("ping", alive);
      socket.on("pong", alive);
      socket.on("error", () => finish("lost"));
      socket.on("close", () => finish("lost"));
      socket.on("message", (bytes, isBinary) => {
        alive();
        if (!isBinary) return;
        let frame: Frame | undefined;
        try {
          frame = codec.decode(Buffer.isBuffer(bytes) ? bytes : Buffer.concat(bytes as Buffer[]));
        } catch {
          return; // Whatever cannot be read proves that the connection works.
        }
        if (!frame) return;
        const { cmd, body } = frame;
        if (this.#hear(body)) return;
        const code = numberOf(body?.error_code) ?? 0;
        if (SESSION_OVER.includes(code)) return finish("expired");
        if (code !== 0) return;
        if (cmd === OPENED_ELSEWHERE) return finish("elsewhere");
        if (cmd === GREETING) {
          onlineSince = performance.now();
          const asked = numberOf(body?.data?.pingInterval);
          beat(asked === undefined ? HEARTBEAT_MS : Math.min(Math.max(asked, 30_000), 150_000));
          this.#isOnline = true;
          for (const waiting of this.#outbox.splice(0)) socket.send(waiting);
          for (const entry of [...listOf(body?.data?.qCmds), ...listOf(body?.data?.ctrl_qCmds)]) this.#begin(socket, pulls, entry);
          this.#events.online();
          return;
        }
        const read = frame;
        work = work.then(() => this.#take(socket, pulls, read)).catch(() => {});
      });
    });
  }

  #begin(socket: Socket, pulls: Map<string, Pull>, entry: Loose): void {
    const cmd = numberOf(entry?.cmd);
    if (cmd === undefined) return;
    const queue = `${cmd}/${numberOf(entry.subCmd) ?? 0}`;
    if (pulls.has(queue)) return;
    const cursor = this.#session.cursors.get(queue);
    pulls.set(queue, { pages: 0, history: cursor === undefined || cursor.history === true });
    this.#pull(socket, queue);
  }

  /** Asks for what follows the queue's cursor, or for its beginning if there is none. */
  #pull(socket: Socket, queue: string): void {
    if (socket.readyState !== socket.OPEN) return;
    const [cmd, sub] = queue.split("/").map(Number) as [number, number];
    const last = this.#session.cursors.get(queue)?.lastId;
    const known = last !== undefined && last !== EMPTY;
    const start = OLD_REACTIONS.includes(cmd) ? null : 1;
    socket.send(encodeFrame(cmd, sub, { first: !known, reqId: `req_${this.#requests++}`, lastId: known ? last : start, preIds: [] }));
  }

  async #take(socket: Socket, pulls: Map<string, Pull>, frame: Frame): Promise<void> {
    const queue = `${frame.cmd}/${frame.sub}`;
    const pull = pulls.get(queue);
    await this.#events.frame(frame, !pull ? "pushed" : pull.history ? "history" : "missed");
    if (!pull) return;
    // Only answers to our own requests move a cursor, and only after their content was handed on.
    const { cursors } = this.#session;
    const data = frame.body?.data;
    const before = cursors.get(queue);
    const lastId = idOf(data?.lastActionId) ?? before?.lastId ?? EMPTY;
    const moved = lastId !== before?.lastId;
    const more = moved && isTrue(data?.more) && ++pull.pages < MAX_PAGES;
    const history = more && pull.history;
    const cursor: Cursor = history ? { lastId, history } : { lastId };
    if (moved || before?.history !== cursor.history) {
      cursors.set(queue, cursor);
      this.#events.moved();
    }
    if (more) this.#pull(socket, queue);
    else pull.history = false;
  }
}
