import { ENDPOINTS } from "../contract/endpoints.ts";
import type { Endpoint } from "../contract/endpoint.ts";
import type { Endpoints } from "../contract/types.ts";
import { ZaloError, invalid } from "../errors.ts";
import { type Loose, bare } from "../json.ts";
import { openReply } from "./envelope.ts";
import type { HttpClient } from "./http.ts";
import type { Session } from "./session.ts";

export type EndpointName = keyof Endpoints;
export type Params<Name extends EndpointName> = Endpoints[Name]["params"];
export type Answer<Name extends EndpointName> = Endpoints[Name]["answer"];

export interface FilePart {
  name: string;
  bytes: Uint8Array;
}

/** Sends requests of a signed-in account. */
export class Caller {
  readonly http: HttpClient;
  readonly session: Session;

  constructor(http: HttpClient, session: Session) {
    this.http = http;
    this.session = session;
  }

  /** `imei`, `clientId` and what is the same every time are added if they were left out. */
  async call<Name extends EndpointName>(name: Name, params?: Params<Name>, file?: FilePart): Promise<Answer<Name>> {
    const endpoint = Object.hasOwn(ENDPOINTS, name) ? ENDPOINTS[name] : undefined;
    if (!endpoint) throw invalid(`there is no endpoint ${name}`);
    if (Boolean(endpoint.file) !== Boolean(file)) throw invalid(file ? `${name} takes no file` : `${name} wants a file`);
    return this.send(endpoint, params as Record<string, unknown> | undefined, file);
  }

  async send(endpoint: Endpoint, params: Record<string, unknown> | undefined, file?: FilePart): Promise<Loose> {
    const { session } = this;
    const plain = endpoint.params === "none" ? undefined : endpoint.params === "empty" ? "" : JSON.stringify(this.#complete(endpoint, params ?? {}));
    const sealed = plain === undefined ? undefined : session.key.seal(plain);
    const open = (data: string) => session.key.open(data);
    let last: unknown;
    for (const host of session.hosts(endpoint.service)) {
      const url = new URL(endpoint.path, host);
      if (endpoint.type !== undefined) url.searchParams.append("type", String(endpoint.type));
      url.searchParams.append("zpw_ver", String(session.profile.version));
      url.searchParams.append("zpw_type", String(session.profile.type));
      const inForm = endpoint.method === "POST" && !endpoint.inQuery && !file;
      if (sealed !== undefined && !inForm && !endpoint.paramField) url.searchParams.append("params", sealed);
      try {
        const reply = file
          ? await this.http.postPiece(url, { field: endpoint.file!, fileName: file.name, bytes: file.bytes, ...(endpoint.paramField && { words: { [endpoint.paramField]: sealed! } }) }, session.cookies)
          : inForm
            ? await this.http.postForm(url, { params: sealed ?? "" }, session.cookies)
            : endpoint.method === "POST"
              ? await this.http.postForm(url, {}, session.cookies)
              : await this.http.get(url, session.cookies);
        return openReply(reply, open);
      } catch (error) {
        // Another server is only asked when this one cannot have acted.
        const untouched = error instanceof ZaloError && (error.code === "offline" || error.httpStatus === 404);
        if (!untouched) throw error;
        last = error;
      }
    }
    throw last;
  }

  #complete(endpoint: Endpoint, given: Record<string, unknown>): Record<string, unknown> {
    const params: Record<string, unknown> = { ...endpoint.defaults };
    // What is not there does not take the place of what is usual.
    for (const [name, value] of Object.entries(given)) if (value !== undefined) params[name] = value;
    if (endpoint.imei) params.imei ??= this.session.device.id;
    if (endpoint.clientId) {
      const id = this.session.nextClientId();
      params.clientId ??= endpoint.clientId === "text" ? String(id) : id;
    }
    return (endpoint.long ?? []).reduce((all, place) => withBare(all, place.split(".")), params);
  }
}

/** A copy in which ids at this place are bare numbers. */
function withBare(value: Loose, [name, ...rest]: string[]): Loose {
  if (name === undefined) return bare(value);
  if (name === "*") return Array.isArray(value) ? value.map((entry) => withBare(entry, rest)) : value;
  if (typeof value !== "object" || value === null || !(name in value)) return value;
  return { ...value, [name]: withBare(value[name], rest) };
}
