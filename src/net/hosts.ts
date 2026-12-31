import { ZaloError } from "../errors.ts";

const DOMAINS = ["zalo.me", "zaloapp.com", "zdn.vn", "zadn.vn"];
/** Where the service keeps files besides. They get no cookies. */
const FILE_DOMAINS = ["dlfl.vn", "dlfl.me", "dlfl.info", "dlmd.me", "mdchat.me", "flchat.vn", "pchat.vn"];

/** Whether cookies may be sent to this address. */
export const isTrusted = (url: URL) => belongsTo(url, DOMAINS);
/** Whether files may be fetched from this address, without cookies. */
export const servesFiles = (url: URL) => belongsTo(url, DOMAINS) || belongsTo(url, FILE_DOMAINS);

function belongsTo(url: URL, domains: string[]): boolean {
  const ours = domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  return ours && (url.protocol === "https:" || url.protocol === "wss:") && !url.port && !url.username && !url.password;
}

export function parseUrl(text: unknown): URL | undefined {
  return typeof text === "string" && URL.canParse(text) ? new URL(text) : undefined;
}

export function blocked(url: URL): ZaloError {
  return new ZaloError("blocked-host", `${url.hostname} is not part of the service`);
}
