import { randomBytes } from "node:crypto";
import * as http from "node:http";
import * as https from "node:https";
import WebSocket from "ws";
import { ZaloError } from "../errors.ts";
import type { Cookies } from "./cookies.ts";
import { blocked, isTrusted, servesFiles } from "./hosts.ts";

const ORIGIN = "https://chat.zalo.me";
const CONNECT_MS = 15_000;
const REPLY_MS = 20_000;
/** For questions that the server answers only once something has happened. */
const PATIENT_MS = 65_000;
const STALLED_MS = 30_000;
/** Idle connections are not kept longer, or a request could go into one that the server is just closing. */
const IDLE_MS = 10_000;
const MAX_REDIRECTS = 4;
export const MAX_BODY = 32 * 1024 * 1024;

export interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

export interface Piece {
  /** The form's field for the file. */
  field: string;
  fileName: string;
  bytes: Uint8Array;
  /** Fields of words that stand before the file. */
  words?: Record<string, string>;
}

/** What is used of a WebSocket. Named here, so that nobody needs the types of `ws` to use this package. */
export interface Socket {
  readonly readyState: number;
  readonly OPEN: number;
  send(bytes: Uint8Array): void;
  ping(): void;
  close(): void;
  terminate(): void;
  on(event: "message", listener: (bytes: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => void): unknown;
  on(event: "open" | "ping" | "pong" | "error" | "close", listener: () => void): unknown;
  removeAllListeners(): unknown;
}

export interface HttpOptions {
  userAgent: string;
  /** Goes to `http.request`, for a proxy for example. */
  agent?: http.Agent | https.Agent;
}

/** Only tests may use this: servers on this machine, without encryption, and nothing else. */
export const LOOPBACK = Symbol("loopback");

/** Requests to the service. It keeps no cookies: whoever sends a request passes them. */
export class HttpClient {
  readonly #options: HttpOptions;
  readonly #agent: http.Agent;
  readonly #loopback: boolean;

  constructor(options: HttpOptions, loopback?: typeof LOOPBACK) {
    this.#options = options;
    this.#loopback = loopback === LOOPBACK;
    this.#agent = options.agent ?? new (this.#loopback ? http : https).Agent({ keepAlive: true, maxSockets: 8, timeout: IDLE_MS });
  }

  /** Whether cookies would be sent to the address. */
  trusts(url: URL): boolean {
    // Tests never reach the real service, not even by mistake.
    return this.#loopback ? url.hostname === "127.0.0.1" : isTrusted(url);
  }

  fetchesFrom(url: URL): boolean {
    return this.#loopback ? this.trusts(url) : servesFiles(url);
  }

  get(url: URL, cookies?: Cookies, options: { patient?: boolean; signal?: AbortSignal | undefined } = {}): Promise<Reply> {
    return this.#send("GET", url, cookies, {}, undefined, options.patient ? PATIENT_MS : REPLY_MS, options.signal);
  }

  postForm(url: URL, form: Record<string, string>, cookies?: Cookies): Promise<Reply> {
    const body = Buffer.from(new URLSearchParams(form).toString());
    return this.#send("POST", url, cookies, { "Content-Type": "application/x-www-form-urlencoded" }, body, REPLY_MS);
  }

  postPiece(url: URL, piece: Piece, cookies: Cookies): Promise<Reply> {
    const boundary = randomBytes(16).toString("hex");
    // As browsers do it: a name must not be able to end the header it stands in.
    const name = piece.fileName.replaceAll('"', "%22").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
    const words = Object.entries(piece.words ?? {}).map(
      ([key, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
    );
    const head =
      `${words.join("")}--${boundary}\r\nContent-Disposition: form-data; name="${piece.field}"; filename="${name}"\r\n` +
      "Content-Type: application/octet-stream\r\n\r\n";
    const body = Buffer.concat([Buffer.from(head), piece.bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    return this.#send("POST", url, cookies, { "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, PATIENT_MS * 2);
  }

  async #send(
    method: string,
    url: URL,
    cookies: Cookies | undefined,
    headers: Record<string, string>,
    body: Buffer | undefined,
    patience: number,
    signal?: AbortSignal,
  ): Promise<Reply> {
    if (!this.trusts(url)) throw blocked(url);
    const limit = AbortSignal.timeout(patience);
    const either = signal ? AbortSignal.any([limit, signal]) : limit;
    const cookie = cookies?.header;
    const response = await this.#open(method, url, { ...headers, ...(cookie && { Cookie: cookie }) }, body, either);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of response as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BODY) throw new ZaloError("too-large", "the answer is too large");
        chunks.push(chunk);
      }
    } catch (cause) {
      response.destroy();
      throw cause instanceof ZaloError ? cause : noReply(cause);
    }
    return { status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) };
  }

  /** Resolves with the headers. What fails before there is a connection is `offline`, and everything later `no-reply`. */
  #open(method: string, url: URL, headers: Record<string, string | number>, body: Buffer | undefined, signal: AbortSignal): Promise<http.IncomingMessage> {
    return new Promise((resolve, reject) => {
      let connected = false;
      let waiting: NodeJS.Timeout | undefined;
      const secure = url.protocol === "https:";
      const request = (secure ? https : http).request(url, {
        method,
        agent: this.#agent,
        signal,
        headers: {
          "User-Agent": this.#options.userAgent,
          Origin: ORIGIN,
          Referer: `${ORIGIN}/`,
          Accept: "*/*",
          ...headers,
          ...(body && { "Content-Length": body.length }),
        },
      });
      const isConnected = () => {
        connected = true;
        clearTimeout(waiting);
      };
      request.on("socket", (socket) => {
        if (request.reusedSocket) return isConnected();
        waiting = setTimeout(() => request.destroy(new Error("no connection in time")), CONNECT_MS);
        socket.once(secure ? "secureConnect" : "connect", isConnected);
      });
      request.on("response", resolve);
      request.on("error", (cause) => {
        clearTimeout(waiting);
        reject(connected ? noReply(cause) : new ZaloError("offline", "no connection", { cause }));
      });
      request.end(body);
    });
  }

  /**
   * Fetches a file without cookies. `from` is a place inside of the file; then the answer begins there, or there is an
   * error.
   */
  async download(address: string | URL, options: { from?: number; signal?: AbortSignal } = {}): Promise<Download> {
    let url = new URL(address);
    const { from = 0 } = options;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol === "http:" && !this.#loopback) url.protocol = "https:";
      if (!this.fetchesFrom(url)) throw blocked(url);
      const stalled = new AbortController();
      const signal = options.signal ? AbortSignal.any([stalled.signal, options.signal]) : stalled.signal;
      let timer = setTimeout(() => stalled.abort(), STALLED_MS);
      const headers: Record<string, string> = from > 0 ? { Range: `bytes=${from}-` } : {};
      const response = await this.#open("GET", url, headers, undefined, signal).finally(() => clearTimeout(timer));
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.destroy();
        if (!URL.canParse(response.headers.location, url.href)) break;
        url = new URL(response.headers.location, url);
        continue;
      }
      const range = /^bytes (\d+)-\d*\/(\d+)$/.exec(response.headers["content-range"] ?? "");
      if (status !== (from > 0 ? 206 : 200) || (from > 0 && Number(range?.[1]) !== from)) {
        response.destroy();
        throw new ZaloError("rejected", `the file could not be fetched: HTTP status ${status}`, { httpStatus: status });
      }
      const length = response.headers["content-length"];
      const size = from > 0 ? Number(range![2]) : length === undefined ? undefined : Number(length);
      async function* chunks() {
        const again = () => (timer = setTimeout(() => stalled.abort(), STALLED_MS));
        try {
          again();
          for await (const chunk of response as AsyncIterable<Buffer>) {
            clearTimeout(timer);
            yield chunk;
            again();
          }
        } catch (cause) {
          throw noReply(cause);
        } finally {
          clearTimeout(timer);
          response.destroy();
        }
      }
      return { size, chunks: chunks() };
    }
    throw new ZaloError("blocked-host", "the file is somewhere else again and again");
  }

  /** A whole file in memory. */
  async downloadAll(address: string | URL, largest = MAX_BODY, signal?: AbortSignal): Promise<Buffer> {
    const file = await this.download(address, signal ? { signal } : {});
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of file.chunks) {
      size += chunk.length;
      if (size > largest) throw new ZaloError("too-large", "the file is larger than allowed");
      parts.push(chunk);
    }
    return Buffer.concat(parts);
  }

  /** Not open yet: wait for its events. */
  openSocket(url: URL, cookies: Cookies): Socket {
    if (!this.trusts(url)) throw blocked(url);
    return new WebSocket(url, {
      headers: { "User-Agent": this.#options.userAgent, Referer: `${ORIGIN}/`, Cookie: cookies.header },
      origin: ORIGIN,
      handshakeTimeout: CONNECT_MS,
      perMessageDeflate: false,
      ...(this.#options.agent && { agent: this.#options.agent }),
    });
  }

  /** Ends idle connections. */
  close(): void {
    if (!this.#options.agent) this.#agent.destroy();
  }
}

export interface Download {
  /** Of the whole file, if that is known. */
  size: number | undefined;
  chunks: AsyncGenerator<Buffer>;
}

function noReply(cause: unknown): ZaloError {
  return new ZaloError("no-reply", "the connection ended before an answer", { cause });
}
