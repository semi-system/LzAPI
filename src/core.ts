import { ENDPOINTS } from "./contract/endpoints.ts";
import { ZaloError, invalid } from "./errors.ts";
import type { Loose } from "./json.ts";
import type { Control, Message, MessageRef, Thread } from "./model.ts";
import type { Caller, EndpointName, FilePart } from "./net/caller.ts";
import type { HttpClient } from "./net/http.ts";
import type { Session } from "./net/session.ts";
import type { Link } from "./realtime/link.ts";

/** What the parts of an account share. */
export interface Core {
  readonly http: HttpClient;
  readonly session: Session;
  readonly caller: Caller;
  readonly link: Link;
  /** Hears everything that is done, before the events of the account. Returns how to stop that. */
  listen(ear: (control: Control) => void): () => void;
  /** Tells that the session is worth saving again. */
  changed(): void;
}

/** Like `call`, for whoever chooses the endpoint while running. */
export function ask(core: Core, name: EndpointName, params?: Record<string, unknown>, file?: FilePart): Promise<Loose> {
  return core.caller.send(ENDPOINTS[name], params, file);
}

/** One of two endpoints, with the thread named as each of them wants it. */
export function askIn(core: Core, thread: Thread, toUser: EndpointName, toGroup: EndpointName, params: Record<string, unknown>, file?: FilePart): Promise<Loose> {
  check(thread);
  if (thread.type === "group") return ask(core, toGroup, { ...params, grid: thread.id }, file);
  return ask(core, toUser, { ...params, [WITH_CAPITAL.has(toUser) ? "toId" : "toid"]: thread.id }, file);
}

/** Only these spell it like that. */
const WITH_CAPITAL = new Set<EndpointName>(["message.link", "message.forward", "message.contact", "message.photo_url"]);

export function check(thread: Thread): void {
  if ((thread?.type !== "user" && thread?.type !== "group") || !/^\d+$/.test(thread.id)) throw invalid("a thread wants a type, user or group, and an id of digits");
}

export function named(message: MessageRef): void {
  check(message.thread);
  if (!message.id || !message.clientId) throw invalid("this message has no ids that others know");
}

/** Waits for something that is done. The ear is there before `start` runs, because the news can be faster than its answer. */
export async function hearing<T>(core: Core, find: (control: Control) => T | undefined, patienceMs: number, start: () => Promise<((found: T) => boolean) | void>): Promise<T> {
  if (!core.link.isRunning) throw invalid("connect first: the answer comes over the connection");
  const heard: T[] = [];
  let check = () => {};
  const stop = core.listen((control) => {
    const found = find(control);
    if (found === undefined) return;
    heard.push(found);
    check();
  });
  try {
    const fits = (await start()) ?? (() => true);
    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ZaloError("no-reply", "the service did not tell in time")), patienceMs);
      check = () => {
        const found = heard.find(fits);
        if (found === undefined) return;
        clearTimeout(timer);
        resolve(found);
      };
      check();
    });
  } finally {
    stop();
  }
}

export type { Message };
