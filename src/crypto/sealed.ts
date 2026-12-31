import type { Sealed } from "./signal.ts";

/** As it goes over the wire: a number for the kind, and the bytes. */
export function wrapSealed(sealed: Sealed): string {
  return Buffer.concat([Buffer.of(sealed.kind === "first" ? 3 : 1), sealed.bytes]).toString("base64");
}

export function unwrapSealed(text: string): Sealed | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return undefined;
  const whole = Buffer.from(text, "base64");
  // Computers write 1, and phones 2.
  const kind = ({ 1: "usual", 2: "usual", 3: "first" } as const)[whole[0]!];
  return kind && { kind, bytes: whole.subarray(1) };
}

/**
 * Whether this can only be something sealed, for texts that come without saying so: the bytes of Signal begin with their
 * version and the public key of the sender.
 */
export function looksSealed(text: string): boolean {
  const sealed = unwrapSealed(text.trim());
  if (!sealed || sealed.bytes[0] !== 0x33) return false;
  // How long the key is, and of which kind.
  const at = sealed.bytes.subarray(1, 13).indexOf(Buffer.of(0x21, 0x05));
  return sealed.kind === "usual" ? at === 1 : at >= 0;
}
