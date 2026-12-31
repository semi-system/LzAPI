/**
 * What went wrong:
 * - `offline`: no connection was made, so the service cannot have seen the request
 * - `no-reply`: the request may have arrived, but no complete answer came back. It may have been done.
 * - `session-expired`: sign in again
 * - `rate-limited`: too often. See `retryAfterMs`
 * - `rejected`: the service refused. See `serverCode`
 * - `protocol`: an answer could not be read. What was asked for may have been done all the same
 * - `blocked-host`: the address does not belong to the service
 * - `too-large`: more than whoever asked was ready to take
 * - `cancelled`: given up by the caller, or declined by a person
 * - `invalid`: the caller asked for something impossible; nothing was sent
 */
export type ErrorCode =
  | "offline"
  | "no-reply"
  | "session-expired"
  | "rate-limited"
  | "rejected"
  | "protocol"
  | "blocked-host"
  | "too-large"
  | "cancelled"
  | "invalid";

export interface ErrorDetails {
  serverCode?: number;
  serverMessage?: string;
  retryAfterMs?: number;
  httpStatus?: number;
  cause?: unknown;
}

export class ZaloError extends Error {
  readonly code: ErrorCode;
  /** The number that the service answered with. */
  readonly serverCode: number | undefined;
  readonly serverMessage: string | undefined;
  readonly retryAfterMs: number | undefined;
  /** If the answer was no success of HTTP. */
  readonly httpStatus: number | undefined;

  constructor(code: ErrorCode, message: string, details: ErrorDetails = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "ZaloError";
    this.code = code;
    this.serverCode = details.serverCode;
    this.serverMessage = details.serverMessage;
    this.retryAfterMs = details.retryAfterMs;
    this.httpStatus = details.httpStatus;
  }
}

/** Damaged data, or the wrong key. */
export function malformed(what = "damaged data or wrong key", cause?: unknown): ZaloError {
  return new ZaloError("protocol", what, { cause });
}

export function invalid(what: string): ZaloError {
  return new ZaloError("invalid", what);
}
