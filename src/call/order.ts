/**
 * Puts sound that arrives unevenly back into an even order. It waits as little as the connection allows: long enough that
 * nearly every packet is there when its turn comes, and no longer, because people interrupt each other if they hear each
 * other late.
 */

import { ahead16 } from "./rtp.ts";

/** In packets of 20 ms. Less is not enough even at home, and with more nobody can talk. */
const LEAST = 2;
const MOST = 15;
const MOST_IN_STORE = 17;
/** More than a second behind or ahead is no late packet but another beginning. */
const FAR = 50;
/** So many times nothing at all, and the other side has stopped sending. */
const PAUSE = 25;
/** After so many packets that came early enough we try it with less delay. */
const PATIENCE = 250;

/**
 * What to play for the next 20 ms. Without `opus` something is missing; `following` is the packet after it, which may
 * hold a rough copy. `undefined`: nothing has come yet, or nobody is sending.
 */
export type NextSound = { opus: Buffer | undefined; following?: Buffer | undefined } | undefined;

/** One packet goes in when it arrives, and one comes out every 20 ms. */
export class Order {
  #waiting = new Map<number, Buffer>();
  /** Counts on where the 16 bits of a packet start again. */
  #newest: number | undefined;
  /** The one to be played next. */
  #turn: number | undefined;
  /** How many packets late we play on purpose. */
  #delay = LEAST + 1;
  /** How many times nothing is to be played, so that we get as late as that. */
  #owed = 0;
  /** How many times in a row nothing was there. */
  #empty = 0;
  /** How many turns before its own a packet came, at the worst, among the last `seen` ones. */
  #margin = Infinity;
  #seen = 0;

  get delayMs(): number {
    return this.#delay * 20;
  }

  put(sequence: number, opus: Buffer): void {
    let number = this.#newest === undefined ? sequence : this.#newest + ahead16(sequence, this.#newest);
    if (this.#newest !== undefined && Math.abs(number - this.#newest) > FAR) {
      this.#beginAgain();
      number = sequence;
    }
    this.#newest = Math.max(this.#newest ?? number, number);
    if (this.#turn !== undefined) {
      const margin = number - this.#turn;
      if (margin < 0) {
        // Its turn is over. The next one like that is waited for, half of the way at a time because it may have been the only one.
        this.#getLater(Math.floor((1 - margin) / 2));
        return;
      }
      this.#margin = Math.min(this.#margin, margin);
      this.#seen++;
    }
    if (!this.#waiting.has(number)) this.#waiting.set(number, opus);
    while (this.#waiting.size > MOST_IN_STORE) {
      // Far too much, as after a halt of the computer: only the latest is worth hearing.
      this.#waiting.delete(this.#first());
      this.#turn = this.#first();
    }
  }

  #first(): number {
    return Math.min(...this.#waiting.keys());
  }

  /** What is to be heard now. To be asked for every 20 ms. */
  take(): NextSound {
    if (this.#turn === undefined) {
      if (this.#waiting.size < this.#delay) return undefined;
      this.#turn = this.#first();
    }
    if (this.#owed > 0) {
      this.#owed--;
      return { opus: undefined };
    }
    const opus = this.#waiting.get(this.#turn);
    if (opus) {
      this.#waiting.delete(this.#turn++);
      this.#empty = 0;
      this.#getEarlier();
      return { opus };
    }
    if (this.#waiting.size > 0) {
      this.#empty = 0;
      return { opus: undefined, following: this.#waiting.get(++this.#turn) };
    }
    if (++this.#empty >= PAUSE) {
      // Not the connection, so it says nothing about how long to wait.
      this.#delay = Math.max(this.#delay - this.#empty, LEAST + 1);
      this.#beginAgain();
      return undefined;
    }
    // It may only be late: then everything moves back instead of being left out.
    this.#delay++;
    return { opus: undefined };
  }

  #getLater(turns: number): void {
    const more = Math.max(0, Math.min(turns, MOST - this.#delay));
    this.#delay += more;
    this.#owed += more;
    this.#margin = Infinity;
    this.#seen = 0;
  }

  /** Leaves one packet out if all came earlier than needed for a while. */
  #getEarlier(): void {
    const isTooLate = this.#delay > MOST;
    if (this.#seen < PATIENCE && !isTooLate) return;
    if ((this.#margin >= LEAST || isTooLate) && this.#delay > LEAST) {
      this.#delay--;
      this.#waiting.delete(this.#turn!);
      this.#turn!++;
    }
    this.#margin = Infinity;
    this.#seen = 0;
  }

  #beginAgain(): void {
    this.#waiting.clear();
    this.#newest = this.#turn = undefined;
    this.#delay = Math.min(this.#delay, MOST);
    this.#owed = this.#empty = this.#seen = 0;
    this.#margin = Infinity;
  }
}
