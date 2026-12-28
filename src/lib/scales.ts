/**
 * How much the game has in the memory of JavaScript, and when the browser tidies it up. Only for the hidden panel.
 *
 * Nobody tells that. Safari has no way to ask, and Chrome says ten million bytes whatever there is. But browsers tell when
 * they have thrown away something that has been handed to a registry. So all long lists of numbers are handed to one when they
 * arrive, those are most of the memory of a hole. And there is always something small that nobody needs any more: as soon
 * as it is gone, the browser has tidied up. Something else of that kind has been through that once before. A browser looks at
 * that only when it looks at everything there is, and that is what takes long.
 */
import { wantsPanel } from "./watcher";

/** One time that the browser has tidied up. `freed` are the bytes of the lists that are gone, out of `from`. */
export type Sweep = { at: number; full: boolean; from: number; freed: number };
/** Whatever the browser tells within so many milliseconds belongs together. */
const SAME = 250;

const YOUNG = "young";
const OLD = "old";
/** What has been handed over: the bytes of a list, or one of the two small things. */
type Told = number | typeof YOUNG | typeof OLD;

export class Scales {
  /** Bytes of all lists that are in the memory now. */
  bytes = 0;
  /** The last time that everything has been looked at. */
  full: Sweep | null = null;
  /** How often the browser has tidied up a little, and how often everything. */
  readonly times = { small: 0, full: 0 };
  /** Told of every new one. What it has come to is added to it a little later. */
  hear: ((sweep: Sweep) => void) | null = null;
  private last: Sweep | null = null;
  private elder: object | null = null;
  private readonly known = new WeakSet<object>();
  private readonly registry: { register(thing: object, told: Told): void } | null;

  /** @param registry another one for the tests */
  constructor(private readonly now = () => performance.now(), registry?: (gone: (told: Told) => void) => { register(thing: object, told: Told): void }) {
    const gone = (told: Told) => this.gone(told);
    this.registry = registry ? registry(gone) : typeof FinalizationRegistry === "undefined" ? null : new FinalizationRegistry(gone);
    this.wait();
  }

  /** Puts all long lists on the scales that are somewhere in there. */
  weigh(value: unknown): void {
    if (!value || typeof value !== "object" || !this.registry) return;
    if (ArrayBuffer.isView(value)) {
      if (this.known.has(value)) return;
      this.known.add(value);
      this.bytes += value.byteLength;
      this.registry.register(value, value.byteLength);
    } else if (!Array.isArray(value) || typeof value[0] === "object") for (const v of Object.values(value)) this.weigh(v);
  }
  /** Counts anew. */
  clear(): void {
    this.times.small = this.times.full = 0;
  }

  /** Nobody has these two any more, or will not have them after the next time. */
  private wait(): void {
    this.registry?.register({}, YOUNG);
    this.elder = {};
    this.registry?.register(this.elder, OLD);
  }
  private gone(told: Told): void {
    const now = this.now();
    let sweep = this.last;
    if (!sweep || now - sweep.at > SAME) {
      this.last = sweep = { at: now, full: false, from: this.bytes, freed: 0 };
      this.times.small++;
      this.hear?.(sweep);
    }
    if (told === YOUNG) this.wait();
    else if (told === OLD) {
      if (sweep.full) return;
      sweep.full = true;
      this.full = sweep;
      this.times.small--;
      this.times.full++;
    } else {
      this.bytes -= told;
      sweep.freed += told;
    }
  }
}

let scales: Scales | null | undefined;
/** Null unless the panel is there. Then it costs nothing. */
export const scalesHere = (): Scales | null => (scales === undefined ? (scales = typeof window !== "undefined" && wantsPanel() ? new Scales() : null) : scales);
