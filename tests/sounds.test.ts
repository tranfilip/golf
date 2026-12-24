import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RECORDINGS } from "../src/game/recordings.ts";
import { synth, type SoundName } from "../src/game/synth.ts";

describe("sounds", () => {
  const names: SoundName[] = ["swing", "driver", "iron", "wedge", "putter", "sand", "rim", "rattle", "bottom", "pole", "turf", "bunker", "path", "leaves", "splash", "step", "motor", "birds", "rain", "tick", "good", "poor", "triumph", "applause"];
  const energy = (d: Float32Array, from: number, to: number) => d.subarray(from, to).reduce((s, v) => s + v * v, 0);

  it.each(names)("%s can be computed", (name) => {
    const d = synth(name, 44100);
    let top = 0;
    for (const v of d) {
      if (!Number.isFinite(v)) throw new Error("not a number");
      top = Math.max(top, Math.abs(v));
    }
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThanOrEqual(1);
    expect(synth(name, 44100)).toEqual(d);
  });

  it("has a knock at the very beginning of every stroke and no two clubs alike", () => {
    const clubs = (["driver", "iron", "wedge", "putter"] as const).map((n) => synth(n, 44100));
    for (const d of clubs) {
      let at = 0;
      d.forEach((v, i) => void (Math.abs(v) > Math.abs(d[at]) && (at = i)));
      expect(at / 44100).toBeLessThan(0.002);
    }
    const tail = clubs.map((d) => energy(d, 4410, d.length) / energy(d, 0, d.length));
    expect(new Set(tail.map((t) => t.toFixed(4))).size).toBe(4);
  });

  it("finds every recording on the disk and every file in the list", () => {
    const listed = [...new Set(Object.values(RECORDINGS).flat())];
    for (const f of listed) expect(existsSync(new URL(`../public/sounds/${f}`, import.meta.url)), f).toBe(true);
    expect(readdirSync(new URL("../public/sounds", import.meta.url)).sort()).toEqual([...listed].sort());
  });

  it("starts every recorded knock at once, so it meets the picture", () => {
    for (const f of Object.values(RECORDINGS).flat().filter((n) => n.endsWith(".wav"))) {
      const b = readFileSync(new URL(`../public/sounds/${f}`, import.meta.url));
      const data = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length));
      let peak = 0;
      data.forEach((v, i) => (peak = Math.abs(v) > Math.abs(data[peak]) ? i : peak));
      expect((peak / b.readUInt32LE(24)) * 1000, f).toBeLessThan(5);
      expect(Math.abs(data[peak]) / 32768, f).toBeGreaterThan(0.85);
      expect(Math.abs(data[data.length - 1]) / 32768, f).toBeLessThan(0.01);
    }
  });
});
