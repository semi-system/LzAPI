import { createDecipheriv } from "node:crypto";
import { gunzipSync, inflateRawSync, inflateSync } from "node:zlib";
import { ZaloError, malformed } from "../errors.ts";
import { fromBase64 } from "./cbc.ts";

/** The largest body that a frame may expand to. */
export const MAX_INFLATED = 16 * 1024 * 1024;

const IV = 16;
const AAD = 16;
const TAG = 16;

/** Opens the `data` of a WebSocket frame. `scheme` is what the frame calls `encrypt`. */
export function openFrame(key: Uint8Array | undefined, scheme: number, data: string): Buffer {
  const decrypted = () => {
    if (!key) throw malformed("encrypted data arrived before its key");
    return decrypt(key, decode(data));
  };
  switch (scheme) {
    case 0:
      return Buffer.from(data);
    case 1:
      return inflate(decode(data));
    case 2:
      return inflate(decrypted());
    case 3:
      return decrypted();
    default:
      throw malformed(`unknown encryption scheme ${scheme}`);
  }
}

function decrypt(key: Uint8Array, data: Buffer): Buffer {
  if (data.length < IV + AAD + TAG || (key.length !== 16 && key.length !== 32)) throw malformed();
  const algorithm = key.length === 16 ? "aes-128-gcm" : "aes-256-gcm";
  try {
    const cipher = createDecipheriv(algorithm, key, data.subarray(0, IV), { authTagLength: TAG });
    cipher.setAAD(data.subarray(IV, IV + AAD));
    cipher.setAuthTag(data.subarray(data.length - TAG));
    return Buffer.concat([cipher.update(data.subarray(IV + AAD, data.length - TAG)), cipher.final()]);
  } catch (cause) {
    throw malformed(undefined, cause);
  }
}

/** Base64, in which the service sometimes percent-encodes `+`, `/` and `=`. */
function decode(data: string): Buffer {
  const plain = data.includes("%")
    ? data.replace(/%2b/gi, "+").replace(/%2f/gi, "/").replace(/%3d/gi, "=")
    : data;
  return fromBase64(plain);
}

export function inflate(data: Uint8Array, limit = MAX_INFLATED): Buffer {
  const read = (how: typeof gunzipSync) => {
    try {
      const plain = how(data, { maxOutputLength: limit });
      if (plain.length > 0) return plain;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") {
        throw new ZaloError("too-large", "data is larger than allowed", { cause });
      }
    }
    return undefined;
  };
  if (isGzip(data)) return read(gunzipSync) ?? fail();
  // A zlib header is not a certain sign, so bare deflate is tried when it does not hold up.
  return read(inflateSync) ?? read(inflateRawSync) ?? fail();
}

export const isGzip = (data: Uint8Array) => data[0] === 0x1f && data[1] === 0x8b;

function fail(): never {
  throw malformed();
}
