/** Starts the fake server. Build it before: `cargo build --manifest-path test/server/fake/Cargo.toml`. */

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const target = process.env.CARGO_TARGET_DIR ?? fileURLToPath(new URL("fake/target", import.meta.url));
const PROGRAM = `${target}/debug/lzapi-fake-server`;

export class FakeServer {
  readonly url: string;
  readonly relay: string;
  readonly #child: ChildProcess;
  readonly #lines: AsyncIterator<string>;
  #last: Promise<unknown> = Promise.resolve();

  private constructor(child: ChildProcess, lines: AsyncIterator<string>, hello: { url: string; relay: string }) {
    this.#child = child;
    this.#lines = lines;
    this.url = hello.url;
    this.relay = hello.relay;
  }

  static async start(context: TestContext): Promise<FakeServer> {
    if (!existsSync(PROGRAM)) throw new Error(`${PROGRAM} is not there: build it first`);
    const child = spawn(PROGRAM, { stdio: ["pipe", "pipe", "inherit"] });
    const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
    const server = new FakeServer(child, lines, JSON.parse((await lines.next()).value));
    context.after(() => server.#child.kill());
    return server;
  }

  /** Orders are carried out one after the other. */
  do(what: string, ...arguments_: unknown[]): Promise<any> {
    const answer = this.#last.then(async () => {
      this.#child.stdin!.write(`${JSON.stringify({ do: what, with: arguments_ })}\n`);
      const { value, done } = await this.#lines.next();
      if (done) throw new Error(`the fake server has gone: ${what}`);
      return JSON.parse(value);
    });
    this.#last = answer.catch(() => {});
    return answer;
  }

  async asked(path: string): Promise<any[]> {
    const requests = (await this.do("requests")) as { path: string; body: any }[];
    return requests.filter((request) => request.path === path).map((request) => request.body);
  }
}

/** Waits until something holds, for five seconds at most. */
export async function until<T>(what: () => T | Promise<T>, name = "it"): Promise<NonNullable<T>> {
  for (let left = 250; left > 0; left--) {
    const value = await what();
    if (value) return value as NonNullable<T>;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`waited for ${name} in vain`);
}
