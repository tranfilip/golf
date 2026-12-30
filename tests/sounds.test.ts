import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seamless } from "../src/game/bank.ts";
import { motorAt, tyreOn } from "../src/game/cartsound.ts";
import { footingAt } from "../src/game/footing.ts";
import { gainOf } from "../src/game/mixer.ts";
import { fileUrl, plainOf } from "../src/lib/files.ts";
import { RECORDINGS, TRACKS } from "../src/game/recordings.ts";
import { rollAt } from "../src/game/rollsound.ts";
import { LOOPS, SOUNDS, synth } from "../src/game/synth.ts";
import { surroundingsOf } from "../src/game/surround.ts";
import { Surf } from "../src/game/surface.ts";
import { CHANNELS, loadSettings, slideTo, VOLUMES } from "../src/lib/storage.ts";
import { worldOf } from "./helpers.ts";

describe("sounds", () => {
  const energy = (d: Float32Array, from: number, to: number) => d.subarray(from, to).reduce((s, v) => s + v * v, 0);

  it.each(SOUNDS)("%s can be computed", (name) => {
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

  it("lets the pole tink briefly, lower at its foot and without a boom", () => {
    /** How often the signal changes its sign tells how high it sounds. */
    const pitch = (d: Float32Array) => d.subarray(0, 1323).reduce((n, v, i, a) => n + (i && v * a[i - 1] < 0 ? 1 : 0), 0) / 0.06;
    for (let take = 0; take < 3; take++) {
      const [high, foot] = (["pole", "poleFoot"] as const).map((n) => synth(n, 44100, take));
      for (const d of [high, foot]) {
        expect(d.length / 44100).toBeLessThanOrEqual(0.151);
        // After 60 ms less than a thousandth is left of it.
        expect(energy(d, 2646, d.length) / energy(d, 0, d.length)).toBeLessThan(0.001);
      }
      expect(pitch(high)).toBeGreaterThan(2500);
      expect(pitch(foot)).toBeLessThan(pitch(high) * 0.6);
    }
  });

  it("finds every recording on the disk and every file in the list", () => {
    const listed = [...new Set(Object.values(RECORDINGS).flat())];
    for (const f of listed) expect(existsSync(new URL(`../public${fileUrl(`/sounds/${f}`)}`, import.meta.url)), f).toBe(true);
    expect(readdirSync(new URL("../public/sounds", import.meta.url)).map(plainOf).sort()).toEqual([...listed].sort());
  });

  it("finds the music on the disk", () => {
    expect(readdirSync(new URL("../public/music", import.meta.url)).map(plainOf).sort()).toEqual([...TRACKS].sort());
  });

  it("runs every loop into its beginning without a jump", () => {
    for (const name of LOOPS) {
      const d = synth(name, 44100);
      let step = 0;
      for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
      expect(Math.abs(d[0] - d[d.length - 1]), name).toBeLessThanOrEqual(step);
    }
  });

  it("lets the motor of the cart climb with the speed and keeps it silent while it stands", () => {
    const tones = [0.2, 2, 4, 6, 8, 10].map((v) => motorAt(v));
    for (let i = 1; i < tones.length; i++) {
      expect(tones[i].hz).toBeGreaterThan(tones[i - 1].hz);
      expect(tones[i].loud).toBeGreaterThan(tones[i - 1].loud);
    }
    expect(motorAt(0).loud).toBe(0);
  });

  it("starts every recorded knock at once, so it meets the picture", () => {
    for (const f of Object.values(RECORDINGS).flat().filter((n) => n.endsWith(".wav"))) {
      const b = readFileSync(new URL(`../public${fileUrl(`/sounds/${f}`)}`, import.meta.url));
      const data = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length));
      let peak = 0;
      data.forEach((v, i) => (peak = Math.abs(v) > Math.abs(data[peak]) ? i : peak));
      expect((peak / b.readUInt32LE(24)) * 1000, f).toBeLessThan(5);
      expect(Math.abs(data[peak]) / 32768, f).toBeGreaterThan(0.85);
      expect(Math.abs(data[data.length - 1]) / 32768, f).toBeLessThan(0.01);
    }
  });
});

describe("what is heard where", () => {
  it("runs a recorded loop into its beginning without a jump", () => {
    const rate = 1000;
    const d = seamless(Float32Array.from({ length: 5 * rate }, (_, i) => Math.sin(i / 7)), rate);
    expect(d.length).toBeLessThan(5 * rate);
    expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThan(0.2);
  });

  it("lets a rolling ball fade away with its speed", () => {
    expect(rollAt(0).loud).toBe(0);
    for (const [slow, fast] of [[0.3, 1], [1, 3], [3, 8]]) {
      expect(rollAt(fast).loud).toBeGreaterThan(rollAt(slow).loud);
      expect(rollAt(fast).rate).toBeGreaterThan(rollAt(slow).rate);
    }
  });

  it("knows what the ground is made of, from the map and under every deck", () => {
    const world = worldOf("hodkovicky", 9);
    const [x0, y0, x1, y1] = world.box;
    const heard = new Map<number, Set<string>>();
    for (let x = x0; x < x1; x += 2)
      for (let y = y0; y < y1; y += 2) {
        const k = world.surfaceAt(x, y);
        heard.set(k, (heard.get(k) ?? new Set()).add(footingAt(world, x, y)));
      }
    expect([...heard.get(Surf.Path)!].sort()).toEqual(["dirt", "gravel", "hard", "wood"]);
    expect([...heard.get(Surf.Bunker)!]).toEqual(["sand"]);
    expect([...heard.get(Surf.Fairway)!].filter((k) => k !== "wood")).toEqual(["lawn"]);
    for (const b of world.bridges) expect(footingAt(world, b.x, b.y)).toBe(b.road ? "hard" : "wood");
    expect(["hard", "gravel", "wood", "rough"].map((k) => tyreOn(k as Parameters<typeof tyreOn>[0]))).toEqual(["tyrePath", "tyreGravel", "tyreWood", "tyreGrass"]);
  });

  it("hears the sea only by the sea and a brook only by the brook", () => {
    const at = (id: string, n: number, x: number, y: number) => {
      const world = worldOf(id, n);
      return surroundingsOf(world, null, { x, y, z: world.height(x, y) + 2, yaw: 0 });
    };
    const links = worldOf("st-andrews", 11);
    expect(at("st-andrews", 11, ...links.hole.pin).sea.near).toBeGreaterThan(0.4);
    const inland = worldOf("hodkovicky", 9);
    const [bx, by] = inland.streams[0].line.p;
    expect(at("hodkovicky", 9, bx, by).brook.near).toBeGreaterThan(0.7);
    const tee = at("hodkovicky", 9, ...inland.hole.line[0]);
    expect([tee.brook.near, tee.sea.near]).toEqual([0, 0]);
  });
});

describe("volumes", () => {
  afterEach(() => vi.unstubAllGlobals());
  const load = (saved?: object) => {
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => (saved && k === "golfingers.settings" ? JSON.stringify(saved) : null) } });
    return loadSettings().volumes;
  };

  it("starts with music at 40, effects at 80 and surroundings at 30 percent", () => {
    expect(load()).toEqual(VOLUMES);
    expect(CHANNELS.map((c) => VOLUMES[c].level)).toEqual([100, 40, 80, 30]);
  });

  it("silences only the group that is turned off", () => {
    for (const off of CHANNELS)
      for (const how of [{ on: false, level: 50 }, { on: true, level: 0 }]) {
        const now = { ...VOLUMES, [off]: how };
        for (const c of CHANNELS) expect(gainOf(c, now), c).toBe(c === off ? 0 : gainOf(c, VOLUMES));
      }
  });

  it("are off with the slider at 0 and remember where it was taken from", () => {
    const off = slideTo(0, 65);
    expect(off).toEqual({ on: false, level: 65 });
    expect(gainOf("music", { ...VOLUMES, music: off })).toBe(0);
    expect(load({ volumes: { ...VOLUMES, music: off } }).music).toEqual(off);
    expect(slideTo(5, 65)).toEqual({ on: true, level: 5 });
  });

  it("keeps what was saved, takes over the old switch and mends what makes no sense", () => {
    const mine = { ...VOLUMES, music: { on: false, level: 65 } };
    expect(load({ volumes: mine })).toEqual(mine);
    expect(load({ sound: false })).toEqual({ ...VOLUMES, master: { on: false, level: 100 } });
    expect(load({ sound: true })).toEqual(VOLUMES);
    expect(load({ volumes: { music: { on: true, level: 900 }, effects: { on: true, level: "x" } } })).toEqual({ ...VOLUMES, music: { on: true, level: 100 } });
  });
});
