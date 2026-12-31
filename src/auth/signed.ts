import { RequestCipher, sign } from "../crypto/request.ts";
import type { Loose } from "../json.ts";
import { openReply } from "../net/envelope.ts";
import type { HttpClient } from "../net/http.ts";
import type { Session } from "../net/session.ts";

/** The cookie that makes a session. */
export const SESSION_COOKIE = "zpw_sek";

/**
 * A request from before the session exists: see "Before signing in" in docs/protocol/envelope.md. The server signs
 * everything it receives, so nothing may be added.
 */
export async function askSigned(http: HttpClient, session: Session, path: string, body: Record<string, unknown>, how: "query" | "form" = "query"): Promise<Loose> {
  const { profile, device, cookies } = session;
  const cipher = RequestCipher.create(profile.type, device.id, device.firstLaunchMs);
  const fields: Record<string, string> = {
    zcid: cipher.requester,
    zcid_ext: cipher.nonce,
    enc_ver: "v2",
    params: cipher.seal(JSON.stringify(body)),
    type: String(profile.type),
    client_version: String(profile.version),
  };
  const tag = path.split("/").at(-1)!.replaceAll("-", "").toLowerCase();
  fields.signkey = sign(tag, fields);
  const url = new URL(path, session.auth);
  if (how === "query") for (const [name, value] of Object.entries(fields)) url.searchParams.append(name, value);
  const reply = how === "query" ? await http.get(url, cookies) : await http.postForm(url, fields);
  cookies.absorb(reply.headers["set-cookie"]);
  return openReply(reply, (data) => cipher.open(data));
}

/** Asks for the key, the servers and everything else about the session, and takes it over. */
export async function refresh(http: HttpClient, session: Session): Promise<Loose> {
  const info = await askSigned(http, session, "/api/login/getLoginInfo", {
    imei: session.device.id,
    computer_name: session.profile.computerName,
    language: "vi",
    ts: Date.now(),
  });
  session.take(info, (url) => http.trusts(url));
  return info;
}
