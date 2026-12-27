/**
 * Things that stand on a hole from its beginning to its end, like trees and clumps of grass, are written down once: where
 * they stand, how large they are and which tone they have. The graphics chip gets that before the hole is shown, and from
 * then on it is only told the numbers of those that are to be drawn, with this model or that one.
 *
 * Whoever sends the places again instead makes Safari pay for it. A list that a picture still on its way reads cannot be
 * written to, so its driver takes new memory for all of that list, even for a single place, and copies what has not changed.
 * With a list for each model that was a hundred of them at once, in the middle of a flight.
 */
import * as THREE from "three";

/** Things in one row of the book. */
const ROW = 256;

/**
 * Opens a book for so many things with eight numbers for each of them.
 * @param write puts the numbers of thing `i` into the list, from `at` on
 */
export function ledger(many: number, write: (i: number, into: Float32Array, at: number) => void): THREE.DataTexture {
  const rows = Math.max(1, Math.ceil(many / ROW));
  const all = new Float32Array(ROW * rows * 8);
  for (let i = 0; i < many; i++) write(i, all, i * 8);
  const book = new THREE.DataTexture(all, ROW * 2, rows, THREE.RGBAFormat, THREE.FloatType);
  book.needsUpdate = true;
  return book;
}

/** Looks up a thing by its number: the first four of what is written about it with `part` 0, the others with 1. */
export const LOOKUP = /* glsl */ `
  vec4 lookup(highp sampler2D book, float number, int part) {
    int i = int(number + 0.5);
    return texelFetch(book, ivec2(i % ${ROW} * 2 + part, i / ${ROW}), 0);
  }`;

/**
 * The numbers for many models in a single piece of memory, each model has a part of its own. All of it goes to the graphics
 * chip at once: that is a few kilobytes, and nothing has to be kept of what was there before.
 */
export class Roll {
  private readonly data: THREE.InstancedInterleavedBuffer;
  /** The numbers themselves. Part `k` begins at `from[k]`. */
  readonly array: Float32Array;
  readonly from: readonly number[];

  /**
   * @param rooms how many copies there can be of each model
   * @param size  numbers for one copy
   */
  constructor(readonly rooms: readonly number[], readonly size = 1) {
    let n = 0;
    this.from = rooms.map((room) => (n += room) - room);
    this.array = new Float32Array(Math.max(1, n) * size);
    this.data = new THREE.InstancedInterleavedBuffer(this.array, size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
  }
  /** Part `k` as a list for a shape. */
  part(k: number): THREE.InterleavedBufferAttribute {
    return new THREE.InterleavedBufferAttribute(this.data, this.size, this.from[k] * this.size);
  }
  /** Something has changed. However often that is said, it is sent once with the next picture. */
  send(): void {
    this.data.needsUpdate = true;
  }
}
