/**
 * JSON in which no id gets damaged. The service sends some ids as bare numbers beyond 2^53, which `JSON.parse` would
 * change without an error. Here they become text, and go back as bare numbers with {@link bare}.
 */

import { malformed } from "./errors.ts";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** Whatever came from the service. Nothing about its form is certain. */
export type Loose = any;

type Reviver = (key: string, value: unknown, context: { source?: string }) => unknown;
const parseWithSource = JSON.parse as (text: string, reviver?: Reviver) => unknown;
const rawJSON = (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON;

const keepLarge: Reviver = (_key, value, context) =>
  typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value) && /^-?\d+$/.test(context.source ?? "")
    ? context.source
    : value;

/** Throws `protocol` if the text is no JSON. */
export function parseJson(text: string | Uint8Array): Loose {
  const words = typeof text === "string" ? text : Buffer.from(text.buffer, text.byteOffset, text.byteLength).toString("utf8");
  try {
    // Looking at every value takes long, and most answers have no such number.
    return /\d{16}/.test(words) ? parseWithSource(words, keepLarge) : JSON.parse(words);
  } catch (cause) {
    throw malformed("an answer that is no JSON", cause);
  }
}

/** JSON in a text, or the thing itself. Text that is no JSON stays as it is. */
export function unfold(value: Loose): Loose {
  if (typeof value !== "string") return value;
  const start = value.trimStart()[0];
  if (start !== "{" && start !== "[") return value;
  try {
    return parseJson(value);
  } catch {
    return value;
  }
}

/** An id that is to be written as a bare number. What is no whole number stays text. */
export function bare(id: string | number | undefined): Loose {
  if (typeof id !== "string" || !/^(0|-?[1-9]\d*)$/.test(id)) return id;
  const number = Number(id);
  return Number.isSafeInteger(number) ? number : rawJSON(id);
}

/** Ids arrive as text or as numbers; zero stands for "none", or for ourselves. */
export function idOf(value: Loose): string | undefined {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  return text && text !== "0" ? text : undefined;
}

/** A whole number, which may have come as text. */
export function numberOf(value: Loose): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && /^\s*-?\d+\s*$/.test(value)) return Number(value);
  return undefined;
}

export function textOf(value: Loose): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Yes or no comes as a boolean, a number or text. */
export function isTrue(value: Loose): boolean {
  return value === true || value === "true" || (numberOf(value) ?? 0) !== 0;
}

export const listOf = (value: Loose): Loose[] => (Array.isArray(value) ? value : []);

/** The first field with a text in it. */
export function firstText(from: Loose, ...names: string[]): string | undefined {
  for (const name of names) {
    const text = textOf(from?.[name]);
    if (text) return text;
  }
  return undefined;
}
