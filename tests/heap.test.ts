/** Behind the curtain Safari is made to tidy up its memory, so that it does not do it in the middle of a stroke. This is a heap that counts like the one of Safari, see Heap.cpp of WebKit. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MB = 2 ** 20;
/** All sizes in MB. `live` is what the game needs, `waste` what the loading has left behind. */
class SafariHeap {
  /** Counted at the end of the last collection, how far it may grow, and by how much each time. */
  size: number;
  most: number;
  eden: number;
  fresh = 0;
  wantsFull = false;
  /** What each of them has found: how much there was before and after it. */
  readonly full: { before: number; after: number }[] = [];
  small = 0;
  /** Asked for by the page, still counted and still held. */
  blocks: { bytes: number; held: boolean; old: boolean }[] = [];
  refs: { of: "elder" | "young"; old: boolean; gone: boolean }[] = [];
  constructor(readonly live: number, private waste: number, most: number) {
    this.size = live + waste;
    this.most = most;
    this.eden = most - this.size;
  }
  take(bytes: number) {
    const block = { bytes, held: true, old: false };
    this.blocks.push(block);
    this.fresh += bytes;
    if (this.fresh > this.most - this.size) this.collect();
    return block;
  }
  private collect() {
    const before = this.size + this.fresh;
    this.fresh = 0;
    const isFull = this.wantsFull;
    this.blocks = this.blocks.filter((b) => b.held || (b.old && !isFull));
    for (const b of this.blocks) b.old = true;
    if (isFull) this.waste = 0;
    // Whoever asks for memory has let go of the elder one as soon as it knew that the younger one was gone.
    for (const [i, ref] of this.refs.entries()) {
      const free = ref.of === "young" || this.refs[i + 1]?.gone;
      if (free && (!ref.old || isFull)) ref.gone = true;
      ref.old = true;
    }
    this.size = this.live + this.waste + this.blocks.reduce((n, b) => n + b.bytes, 0);
    if (isFull) {
      this.full.push({ before, after: this.size });
      this.most = 2 * this.size;
      this.eden = this.most - this.size;
      this.wantsFull = false;
    } else {
      this.small++;
      this.wantsFull = (this.most - this.size) / this.most < 1 / 3;
      this.most = Math.max(this.most, this.size + this.eden);
    }
  }
  /** How soon Safari comes back to look at everything: this share of what has come since then has to be rubbish. */
  get deathRate() {
    const { before, after } = this.full.at(-1)!;
    return Math.max(0, (before - after) / before);
  }
}

let heap: SafariHeap;
beforeEach(() => {
  vi.resetModules();
  vi.doMock("../src/lib/engine.ts", () => ({ WEBKIT: true }));
  vi.stubGlobal("ArrayBuffer", class {
    private readonly block;
    constructor(bytes: number, how?: { maxByteLength: number }) {
      // Anything else would be filled with zeros and really take up memory.
      expect(how?.maxByteLength).toBe(bytes);
      this.block = heap.take(bytes / MB);
    }
    resize() {
      this.block.held = false;
    }
  });
  vi.stubGlobal("WeakRef", class {
    private readonly ref: SafariHeap["refs"][number];
    constructor() {
      this.ref = { of: heap.refs.length % 2 ? "young" : "elder", old: false, gone: false };
      heap.refs.push(this.ref);
    }
    deref() {
      return this.ref.gone ? undefined : {};
    }
  });
});
afterEach(() => {
  vi.doUnmock("../src/lib/engine.ts");
  vi.unstubAllGlobals();
});

describe("the memory of Safari behind the curtain", () => {
  it.each([["after the first hole", 110, 60, 260], ["after the next one, when there is room for a lot", 140, 400, 1070], ["on a small phone", 60, 5, 130]])("is looked through twice %s", async (_, live, waste, most) => {
    heap = new SafariHeap(live, waste, most);
    const { tidyUp } = await import("../src/lib/heap.ts");
    const rounds = await tidyUp();
    expect(rounds.map((r) => r.full)).toEqual([true, true]);
    expect(heap.full).toHaveLength(2);
    // The first time everything is gone that nobody needs. The second time hardly anything is left to be found, so it is not worth it to come back soon.
    expect(heap.full[0].after).toBeLessThan(live * 2.3);
    expect(heap.deathRate).toBeLessThan(0.12);
    // A stroke leaves a few MB behind. That is a long way from here to the next time.
    expect(heap.most - heap.size).toBeGreaterThan(100);
    expect(heap.wantsFull).toBe(false);
  });
  it("is left alone when somebody goes away meanwhile, and in browsers that have another way", async () => {
    heap = new SafariHeap(100, 50, 300);
    const { tidyUp } = await import("../src/lib/heap.ts");
    expect(await tidyUp(() => true)).toEqual([]);
    vi.resetModules();
    vi.doMock("../src/lib/engine.ts", () => ({ WEBKIT: false }));
    const { tidyUp: elsewhere } = await import("../src/lib/heap.ts");
    expect(await elsewhere()).toEqual([]);
    expect(heap.small).toBe(0);
  });
  it("is not asked for without end when Safari does not look at everything", async () => {
    heap = new SafariHeap(100, 50, 1e6);
    const { tidyUp } = await import("../src/lib/heap.ts");
    expect(await tidyUp()).toEqual([{ full: false, bytes: 4096 * MB }]);
    expect(heap.blocks.some((b) => b.held)).toBe(false);
  });
});
