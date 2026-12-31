/**
 * Writes `src/contract/endpoints.ts` and `src/contract/types.ts` from the samples. With `--check` it only looks whether
 * they are up to date.
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { nameOf } from "./names.ts";

interface Sample {
  what: string;
  seen: string | null;
  request: { method: "GET" | "POST"; service: string; path: string; params: unknown; query?: { type: number | null }; optional?: string[]; inQuery?: boolean; irreversible?: boolean };
  response?: unknown;
  errors?: Record<string, string>;
  notes?: string[];
}
interface Override {
  optional?: string[];
  extra?: Record<string, unknown>;
  defaults?: Record<string, unknown>;
  emptyText?: true;
  keepClientId?: true;
  fileField?: string;
  paramField?: string;
  /** Places of ids that are short in the sample, because it comes from a fake server. */
  long?: string[];
}

/** What stands for the same everywhere, and may be left out. */
const USUAL: Record<string, unknown> = { ttl: 0, zsource: -1, language: "vi", clientLang: "vi", cliLang: "vi", lang: "vi", computer_name: "PC", pc_name: "PC" };
/** Used before there is a session. They are sealed in another way, and have functions of their own. */
const isSigned = (path: string) => /^\/api\/(login|register)\//.test(path);
/** From this many digits on, a number may be an id. */
const LONG = 11;

const parse = (text: string) =>
  (JSON.parse as any)(text, (_: string, value: unknown, { source }: { source?: string }) =>
    typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 10 ** (LONG - 1) ? { long: source } : value,
  );
const isLong = (value: unknown): value is { long: string } => typeof value === "object" && value !== null && "long" in value;
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));
const isId = (name: string) => /^[ug]?\d{6,}$/.test(name) || /^<text/.test(name);

function merge(types: string[]): string {
  const all = [...new Set(types.flatMap((type) => (type.includes("{") ? [type] : type.split(" | "))))];
  if (all.includes("unknown") && all.length > 1) all.splice(all.indexOf("unknown"), 1);
  return all.length === 0 ? "unknown" : all.join(" | ");
}

function typeOf(value: unknown, depth: string, optional: (name: string) => boolean): string {
  if (value === null || value === undefined) return "unknown";
  if (isLong(value)) return "number | string";
  if (Array.isArray(value)) {
    const inner = merge(value.map((entry) => typeOf(entry, depth, optional)));
    return /[ |]/.test(inner) && !inner.startsWith("{") ? `(${inner})[]` : `${inner.includes("} | ") ? `(${inner})` : inner}[]`;
  }
  if (typeof value !== "object") return typeof value;
  const fields = Object.entries(value);
  if (fields.length === 0) return "Record<string, unknown>";
  if (fields.every(([name]) => isId(name))) return `Record<string, ${merge(fields.map(([, inner]) => typeOf(inner, depth, optional)))}>`;
  const more = `${depth}  `;
  return `{\n${fields.map(([name, inner]) => `${more}${key(name)}${optional(name) ? "?" : ""}: ${typeOf(inner, more, optional)};`).join("\n")}\n${depth}}`;
}

/** Where the service gets numbers that may be ids: `msgs.*.globalMsgId`. */
function longPlaces(value: unknown, path: string): string[] {
  if (isLong(value)) return [path];
  if (Array.isArray(value)) return [...new Set(value.flatMap((entry) => longPlaces(entry, `${path}.*`)))];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, inner]) => longPlaces(inner, path ? `${path}.${name}` : name));
}

function asLong(value: any, [name, ...rest]: string[]): any {
  if (name === undefined) return { long: String(value) };
  if (name === "*") return value.map((entry: unknown) => asLong(entry, rest));
  if (!(name in value)) throw new Error(`there is no ${name}`);
  return { ...value, [name]: asLong(value[name], rest) };
}

const comment = (lines: string[], depth: string) => {
  const text = lines.map((line) => line.replaceAll("*/", "* /").replace(/\[([^\]]+)\]\([^)]*\.json\)/g, "`$1`"));
  return text.length === 1 ? `${depth}/** ${text[0]} */` : `${depth}/**\n${text.map((line) => `${depth} *${line ? ` ${line}` : ""}`).join("\n")}\n${depth} */`;
};

const overrides = JSON.parse(readFileSync("contract/overrides.json", "utf8")) as Record<string, Override>;
const table: string[] = [];
const types: string[] = [];
const samples = ["http", "client"].flatMap((root) =>
  readdirSync(`contract/${root}`).sort().flatMap((service) =>
    readdirSync(`contract/${root}/${service}`).sort().map((file) => ({ file, sample: parse(readFileSync(`contract/${root}/${service}/${file}`, "utf8")) as Sample })),
  ),
);
const known = new Set<string>();
for (const { file, sample } of samples) {
  const { method, service, path, params, query } = sample.request;
  const name = file.slice(0, -".json".length);
  if (known.has(name)) throw new Error(`${name} is there twice`);
  if (name !== nameOf(path) && name !== `${nameOf(path)}.post`) throw new Error(`${name} is not the name of ${path}`);
  known.add(name);
  if (isSigned(path)) continue;
  const override = overrides[name] ?? {};
  const fields = params === null ? null : (override.long ?? []).reduce((all, place) => asLong(all, place.split(".")), { ...(params as Record<string, unknown>), ...override.extra } as any) as Record<string, unknown>;
  const has = (field: string) => fields !== null && field in fields;
  const defaults: Record<string, unknown> = { ...Object.fromEntries(Object.entries(USUAL).filter(([field]) => has(field) && !(field in (override.extra ?? {})))), ...override.defaults };
  // The number of a language in one place.
  if (typeof fields?.lang === "number") defaults.lang = fields.lang;
  const auto = [has("imei") && "imei", has("clientId") && !override.keepClientId && "clientId"].filter((field) => field !== false);
  const optional = new Set([...(sample.request.optional ?? []), ...(override.optional ?? []), ...Object.keys(override.extra ?? {}), ...Object.keys(defaults), ...auto]);
  const isText = auto.includes("clientId") && typeof fields!.clientId === "string";
  const long = longPlaces(fields, "");
  const row = {
    service,
    method,
    path,
    ...(fields === null ? { params: override.emptyText ? "empty" : "none" } : {}),
    ...(auto.includes("imei") && { imei: true }),
    ...(auto.includes("clientId") && { clientId: isText ? "text" : "number" }),
    ...(Object.keys(defaults).length > 0 && { defaults }),
    ...(long.length > 0 && { long }),
    ...(sample.request.inQuery && { inQuery: true }),
    ...(override.fileField && { file: override.fileField }),
    ...(override.paramField && { paramField: override.paramField }),
    ...(query?.type && { type: query.type }),
  };
  table.push(`  ${JSON.stringify(name)}: ${JSON.stringify(row)},`);

  const errors = Object.entries(sample.errors ?? {}).filter(([, meaning]) => meaning).map(([code, meaning]) => `Error ${code}: ${meaning}`);
  const lines = [
    `${sample.what}. \`${method} ${path}\``,
    ...[...(sample.notes ?? []), ...errors].flatMap((note) => ["", note]),
    ...(sample.request.irreversible ? ["", "**This cannot be undone.**"] : []),
    "",
    sample.seen ? `Seen working on ${sample.seen}.` : "@experimental Never seen working with the real service.",
  ];
  const paramsType = fields === null ? "Record<string, never>" : typeOf(fields, "    ", (field) => optional.has(field));
  const answer = sample.response === undefined ? "unknown" : typeOf(sample.response, "    ", () => true);
  types.push(`${comment(lines, "  ")}\n  ${JSON.stringify(name)}: {\n    params: ${paramsType};\n    answer: ${answer};\n  };`);
}
for (const name of Object.keys(overrides)) if (!known.has(name)) throw new Error(`overrides.json names ${name}, which is not there`);


const HEAD = "// Written by scripts/generate.ts from the samples in contract/. Change those, not this.\n\n";
const outputs = {
  "src/contract/endpoints.ts": `${HEAD}import type { Endpoint } from "./endpoint.ts";\nimport type { Endpoints } from "./types.ts";\n\nexport const ENDPOINTS: { readonly [Name in keyof Endpoints]: Endpoint } = {\n${table.join("\n")}\n};\n`,
  "src/contract/types.ts": `${HEAD}/** What every endpoint takes and gives. Fields of answers are only those that were seen, and any may be missing. */\nexport interface Endpoints {\n${types.join("\n\n")}\n}\n`,
};
for (const [path, text] of Object.entries(outputs)) {
  if (!process.argv.includes("--check")) writeFileSync(path, text);
  else if (readFileSync(path, "utf8") !== text) throw new Error(`${path} is old: run npm run generate`);
}
console.log(`${table.length} endpoints`);
