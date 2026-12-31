/** The cookies of one account. */
export class Cookies {
  readonly #all = new Map<string, string>();

  static fromHeader(header: string): Cookies {
    const cookies = new Cookies();
    for (const pair of header.split("; ")) {
      const at = pair.indexOf("=");
      if (at > 0) cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return cookies;
  }

  /** An empty value removes the cookie. */
  set(name: string, value: string): void {
    if (!name) return;
    if (value) this.#all.set(name, value);
    else this.#all.delete(name);
  }

  has(name: string): boolean {
    return this.#all.has(name);
  }

  /** Takes over the cookies that a server has set, including removals. */
  absorb(headers: readonly string[] | undefined): void {
    for (const cookie of headers ?? []) {
      const [pair = "", ...attributes] = cookie.split(";");
      const at = pair.indexOf("=");
      if (at < 0) continue;
      const value = pair.slice(at + 1).trim();
      const gone = value.toUpperCase() === "EXPIRED" || attributes.some(removes);
      this.set(pair.slice(0, at).trim(), gone ? "" : value);
    }
  }

  /** `a=1; b=2`, as sent to the service. */
  get header(): string {
    return [...this.#all].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

function removes(attribute: string): boolean {
  const [name = "", value = ""] = attribute.split("=");
  switch (name.trim().toLowerCase()) {
    case "max-age":
      return /^\s*-?\d+\s*$/.test(value) && Number(value) <= 0;
    case "expires":
      // Servers delete with the start of Unix time; other dates only shorten a session.
      return value.includes("1970") || value.includes("1969");
    default:
      return false;
  }
}
