import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Where the keys of encrypted conversations are kept. What was set has to be there after a crash, before the promise
 * resolves: a key that is used twice could let others read what was sealed with it. **Everything in here is secret.**
 */
export interface SecretStore {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

/** Forgets everything when the program ends. */
export class MemoryStore implements SecretStore {
  readonly #all = new Map<string, string>();

  async get(name: string): Promise<string | undefined> {
    return this.#all.get(name);
  }

  async set(name: string, value: string): Promise<void> {
    this.#all.set(name, value);
  }

  async delete(name: string): Promise<void> {
    this.#all.delete(name);
  }
}

/** One file for each name, which only the user of the computer may read. They are not encrypted: use a folder that is. */
export class FolderStore implements SecretStore {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  #path(name: string): string {
    return join(this.#folder, `${encodeURIComponent(name)}.json`);
  }

  async get(name: string): Promise<string | undefined> {
    try {
      return await readFile(this.#path(name), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async set(name: string, value: string): Promise<void> {
    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    // Whoever reads it sees either the old one or the new one.
    const fresh = `${this.#path(name)}.${randomUUID()}.new`;
    await writeFile(fresh, value, { mode: 0o600, flush: true });
    await rename(fresh, this.#path(name));
  }

  async delete(name: string): Promise<void> {
    await rm(this.#path(name), { force: true });
  }
}
