import { inflate, isGzip } from "../crypto/frame.ts";
import { ZaloError, malformed } from "../errors.ts";
import { type Loose, numberOf, parseJson } from "../json.ts";
import { MAX_BODY, type Reply } from "./http.ts";

/** Session over: these two codes, and nothing else. */
export const SESSION_OVER = [600, -102];
const TOO_OFTEN = [18012, -69];

/**
 * Unwraps an answer down to its `data`, checking the error code of every layer on the way. `open` decrypts with the key
 * that belongs to the request.
 */
export function openReply(reply: Reply, open: (data: string) => Buffer): Loose {
  if (reply.status !== 200) throw httpError(reply.status);
  const body = isGzip(reply.body) ? inflate(reply.body, MAX_BODY) : reply.body;
  const envelope = parseJson(body);
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) throw malformed("an answer of an unknown form");
  const data = takeData(envelope);
  if (typeof data !== "string") return data;
  const inner = parseJson(open(data));
  if (typeof inner !== "object" || inner === null || !("error_code" in inner)) return inner;
  const within = takeData(inner);
  if (typeof within !== "string") return within;
  try {
    return parseJson(within);
  } catch {
    return within;
  }
}

function httpError(status: number): ZaloError {
  // After a failure inside of the server, nobody knows what was done.
  const code = status === 429 ? "rate-limited" : status >= 500 ? "no-reply" : "rejected";
  return new ZaloError(code, `HTTP status ${status}`, { httpStatus: status });
}

function takeData(envelope: Loose): Loose {
  const code = numberOf(envelope.error_code) ?? 0;
  if (code === 0) return envelope.data ?? null;
  throw refusal(code, envelope.error_message, envelope.data);
}

export function refusal(serverCode: number, message?: unknown, data?: Loose): ZaloError {
  const serverMessage = typeof message === "string" && message ? message : undefined;
  const said = serverMessage ? `: ${serverMessage}` : "";
  if (SESSION_OVER.includes(serverCode)) return new ZaloError("session-expired", `the session has ended${said}`, { serverCode, ...(serverMessage && { serverMessage }) });
  const left = numberOf(data?.time_left);
  return new ZaloError(TOO_OFTEN.includes(serverCode) ? "rate-limited" : "rejected", `the service refused with code ${serverCode}${said}`, {
    serverCode,
    ...(serverMessage && { serverMessage }),
    ...(left !== undefined && { retryAfterMs: left }),
  });
}
