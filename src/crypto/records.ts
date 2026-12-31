import { malformed } from "../errors.ts";

/** One numbered field of a record in the form of protocol buffers: a number, or text, bytes or another record. */
export type Field = [place: number, value: bigint | Buffer];

/** Reads all fields. Throws if the record is damaged. */
export function fields(record: Uint8Array): Field[] {
  const bytes = Buffer.from(record.buffer, record.byteOffset, record.byteLength);
  const found: Field[] = [];
  let at = 0;
  const varint = () => {
    let number = 0n;
    for (let shift = 0n; shift < 64n; shift += 7n) {
      const byte = bytes[at++];
      if (byte === undefined) break;
      number |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return BigInt.asUintN(64, number);
    }
    throw malformed("a damaged record");
  };
  const take = (count: bigint) => {
    if (count > BigInt(bytes.length - at)) throw malformed("a damaged record");
    const part = bytes.subarray(at, at + Number(count));
    at += Number(count);
    return part;
  };
  while (at < bytes.length) {
    const head = varint();
    const place = Number(head >> 3n);
    switch (Number(head & 7n)) {
      case 0:
        found.push([place, varint()]);
        break;
      case 1:
        found.push([place, take(8n)]);
        break;
      case 2:
        found.push([place, take(varint())]);
        break;
      case 5:
        found.push([place, take(4n)]);
        break;
      default:
        throw malformed("a damaged record");
    }
  }
  return found;
}

export function varint(number: bigint | number): Buffer {
  const bytes: number[] = [];
  let rest = BigInt.asUintN(64, BigInt(number));
  while (rest >= 0x80n) {
    bytes.push(Number(rest & 0x7fn) | 0x80);
    rest >>= 7n;
  }
  bytes.push(Number(rest));
  return Buffer.from(bytes);
}

export function numberField(place: number, value: bigint | number): Buffer {
  return Buffer.concat([varint(place << 3), varint(value)]);
}

export function bytesField(place: number, value: Uint8Array | string): Buffer {
  const bytes = typeof value === "string" ? Buffer.from(value) : value;
  return Buffer.concat([varint((place << 3) | 2), varint(bytes.length), bytes]);
}
