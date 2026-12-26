/** Sounds hand their nodes on instead of making new ones, and what follows the picture only tells the sound card about changes that somebody could hear. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Glide, Loop, speak } from "../src/game/voices.ts";

type Param = { value: number; setTargetAtTime: ReturnType<typeof vi.fn>; cancelScheduledValues: ReturnType<typeof vi.fn> };
const param = (value = 0): Param => ({ value, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
/** As much of the sound card as this needs. `made` counts the nodes by their kind. */
function card() {
  const made: Record<string, number> = {};
  const node = (kind: string) => {
    made[kind] = (made[kind] ?? 0) + 1;
    return { context: ctx, kind, gain: param(1), frequency: param(), Q: param(), pan: param(), playbackRate: param(1), connect: vi.fn((to: unknown) => to), disconnect: vi.fn(), onended: null as (() => void) | null };
  };
  const ctx = {
    currentTime: 0,
    createGain: () => node("gain"), createBiquadFilter: () => node("filter"), createStereoPanner: () => node("side"), createBufferSource: () => node("source"),
  };
  return { ctx: ctx as unknown as AudioContext, made, out: node("out") as unknown as AudioNode };
}
const buffer = {} as AudioBuffer;

describe("the voices of short sounds", () => {
  it("are used again as soon as a sound is over, but never by two at a time", () => {
    const { made, out } = card();
    const [a, b] = [speak(out, buffer, true), speak(out, buffer, false)];
    expect(b.g).not.toBe(a.g);
    a.src.onended!({} as Event);
    const c = speak(out, buffer, true);
    expect(c.g).toBe(a.g);
    expect(c.src).not.toBe(a.src);
    for (let i = 0; i < 100; i++) speak(out, buffer, true).src.onended!({} as Event);
    expect(made).toMatchObject({ gain: 3, filter: 3, source: 103 });
  });

  it("go through the filter only when they should, and come from a side only when they have one", () => {
    const { made, out } = card();
    const plain = speak(out, buffer, false);
    expect(plain.src.connect).toHaveBeenCalledWith(plain.g);
    expect(plain.side).toBeNull();
    plain.src.onended!({} as Event);
    const placed = speak(out, buffer, true, true);
    expect(placed.src.connect).toHaveBeenCalledWith(placed.tone);
    expect(placed.g).not.toBe(plain.g);
    expect(made.side).toBe(1);
  });

  it("leave nothing behind for the next sound", () => {
    const { out } = card();
    const a = speak(out, buffer, true, true);
    a.src.onended!({} as Event);
    for (const p of [a.tone.frequency, a.g.gain, a.side!.pan]) expect(p.cancelScheduledValues).toHaveBeenCalledWith(0);
    expect(a.src.disconnect).toHaveBeenCalled();
  });
});

describe("something that glides", () => {
  it("only passes on what can be heard, and always gets to silence", () => {
    const p = param();
    const glide = new Glide(p as unknown as AudioParam, 0.1);
    const told = () => p.setTargetAtTime.mock.calls.map(([v]) => v);
    glide.to(0.5, 0);
    glide.to(0.6, 0.01);
    expect(told()).toEqual([0.5]);
    glide.to(0.6, 0.06);
    glide.to(0.6, 0.2);
    glide.to(0.6005, 0.3);
    expect(told()).toEqual([0.5, 0.6]);
    glide.to(0, 0.4);
    glide.to(0, 0.5);
    expect(told()).toEqual([0.5, 0.6, 0]);
  });
});

describe("something that comes back", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it("is taken off the desk while nobody hears it", () => {
    const { ctx, out, made } = card();
    const loop = new Loop(ctx, out, 0.1);
    const node = loop.input as unknown as { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; gain: Param };
    expect(loop.start()).toBe(true);
    loop.stop();
    // Called back before it was gone: it goes on where it was.
    vi.advanceTimersByTime(300);
    expect(loop.start()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(node.disconnect).not.toHaveBeenCalled();
    loop.stop();
    vi.advanceTimersByTime(5000);
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(loop.start()).toBe(true);
    expect(node.connect).toHaveBeenCalledTimes(2);
    expect(made.gain).toBe(1);
  });
});
