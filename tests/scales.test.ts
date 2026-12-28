/** The hidden panel weighs what the game has in the memory of JavaScript, and hears from a registry when the browser has tidied up. */
import { describe, expect, it } from "vitest";
import { Scales, type Sweep } from "../src/lib/scales.ts";
import { Stalls } from "../src/lib/stalls.ts";
import type { Turn } from "../src/lib/watcher.ts";

/** A browser that throws away what it is told to, at the time it is told. */
function browser() {
  const there: { thing: WeakRef<object>; told: unknown; age: number }[] = [];
  let [time, gone] = [0, (_: never) => {}];
  const scales = new Scales(() => time, (hear) => {
    gone = hear as typeof gone;
    return { register: (thing, told) => void there.push({ thing: new WeakRef(thing), told, age: 0 }) };
  });
  const heard: Sweep[] = [];
  scales.hear = (sweep) => heard.push(sweep);
  /** Tidies up. What has been through that before is only looked at if it is everything's turn. */
  const sweep = (at: number, everything: boolean, lost: unknown[] = []) => {
    time = at;
    const held = (scales as unknown as { elder: object }).elder;
    for (const one of [...there]) {
      const thing = one.thing.deref()!;
      const needed = thing === held || (ArrayBuffer.isView(thing) && !lost.includes(thing));
      if (needed || (one.age && !everything)) one.age++;
      else {
        there.splice(there.indexOf(one), 1);
        gone(one.told as never);
      }
    }
  };
  return { scales, sweep, heard };
}

describe("the memory of JavaScript", () => {
  it("is weighed list by list, and each of them only once", () => {
    const { scales } = browser();
    const [a, b] = [new Float32Array(1000), new Uint8Array(500)];
    scales.weigh({ parts: [{ a }, { b, name: "tree", none: null }], many: [1, 2, 3] });
    expect(scales.bytes).toBe(4500);
    scales.weigh([a, new Float64Array(10)]);
    expect(scales.bytes).toBe(4580);
  });
  it("tells a small sweep from one that has looked at everything", () => {
    const { scales, sweep, heard } = browser();
    const [old, young] = [new Float32Array(1000), new Float32Array(100)];
    scales.weigh([old]);
    sweep(1000, false);
    scales.weigh([young]);
    sweep(2000, false, [old, young]);
    // The old one is not needed either, but nobody has looked at it.
    expect(heard).toEqual([{ at: 1000, full: false, from: 4000, freed: 0 }, { at: 2000, full: false, from: 4400, freed: 400 }]);
    expect(scales.full).toBeNull();
    sweep(3000, true, [old]);
    expect(heard[2]).toEqual({ at: 3000, full: true, from: 4000, freed: 4000 });
    expect(scales.full).toBe(heard[2]);
    expect(scales.times).toEqual({ small: 2, full: 1 });
    expect(scales.bytes).toBe(0);
    scales.clear();
    expect(scales.times).toEqual({ small: 0, full: 0 });
  });
});

describe("a stall in which the browser has tidied up", () => {
  const turn = (at: number) => ({
    first: false, painted: true, full: true, calls: 1, triangles: 1, scale: 1, limit: Infinity, change: null, dots: 2, level: "high", late: 0, time: 0, tick: 1000 / 60, camera: [0, 0, 0], ball: [0, 0, 0],
    at, began: at, work: 3, drawing: 1, made: { shaders: 0, maps: 0, shapes: 0 }, size: [860, 1400], fresh: { things: [], ways: [], came: [], shaders: [] },
  }) satisfies Turn;
  const sweep = (at: number): Sweep => ({ at, full: true, from: 8e7, freed: 3e7 });
  it("says so, also when the browser tells it a moment too late", () => {
    const stalls = new Stalls();
    for (const at of [0, 17]) stalls.turn(turn(at), "let", 50);
    stalls.swept(sweep(80));
    stalls.turn(turn(90), "let", 50);
    expect(stalls.list[0].sweep).toMatchObject({ at: 80 });
    for (const at of [107, 180]) stalls.turn(turn(at), "let", 50);
    expect(stalls.list[0].sweep).toBeNull();
    stalls.swept(sweep(182));
    expect(stalls.list[0].sweep).toMatchObject({ at: 182 });
    // This one is over long before the next stall.
    for (const at of [197, 214]) stalls.turn(turn(at), "let", 50);
    stalls.swept(sweep(220));
    for (const at of [231, 300]) stalls.turn(turn(at), "let", 50);
    expect(stalls.list[0].sweep).toBeNull();
  });
});
