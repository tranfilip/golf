/**
 * The ball while it rolls: a soft brush through grass, hardly anything on a green, a hum on a hard path, a rattle on
 * gravel, knocks from plank to plank. Loudness, pitch and brightness follow the speed, so it dies away with the ball.
 */
import { take } from "./bank";
import type { Footing } from "./footing";
import { clamp } from "./geom";
import { mixer, type Mixer } from "./mixer";
import type { SoundName } from "./synth";
import { Glide, Loop } from "./voices";

type Voice = { name: SoundName; /** Loudness of a fast ball. */ gain: number; /** Hz above which nothing is left of it, for a slow and for a fast ball. */ top: readonly [number, number] };
const GRASS = [900, 4200] as const;
const VOICES: Record<Exclude<Footing, "water">, Voice> = {
  green: { name: "rollGrass", gain: 0.05, top: [500, 1500] },
  lawn: { name: "rollGrass", gain: 0.11, top: GRASS },
  rough: { name: "rollGrass", gain: 0.15, top: [1100, 5200] },
  snow: { name: "rollGrass", gain: 0.07, top: [500, 1600] },
  sand: { name: "rollGravel", gain: 0.05, top: [500, 1500] },
  dirt: { name: "rollHard", gain: 0.12, top: [500, 1700] },
  hard: { name: "rollHard", gain: 0.17, top: [1100, 5200] },
  ice: { name: "rollHard", gain: 0.12, top: [1500, 6500] },
  gravel: { name: "rollGravel", gain: 0.24, top: [1800, 7500] },
  wood: { name: "rollWood", gain: 0.17, top: [900, 4200] },
};
/** Slower than this, in m/s, the ball is not heard, and from this speed on it does not get any louder. */
const STILL = 0.12;
const FAST = 9;
/** Seconds in which the sound follows the ball, and in which it is gone when the ball stops or leaves the ground. */
const FOLLOW = 0.05;
const FADE = 0.09;

/** What a rolling ball sounds like at some speed: loudness from 0 to 1, speed of the tape and brightness from 0 to 1. */
export function rollAt(speed: number, out = { loud: 0, rate: 0, bright: 0 }): { loud: number; rate: number; bright: number } {
  const s = clamp((speed - STILL) / (FAST - STILL), 0, 1);
  out.loud = s ** 0.75;
  out.rate = 0.72 + 0.55 * s ** 0.6;
  out.bright = s ** 0.7;
  return out;
}
const now = rollAt(0);

/** One for every kind of ground, made when a ball rolls there for the first time. Null while its sound is not there yet. */
function make({ ctx, effects }: Mixer, name: SoundName) {
  const buffer = take(name);
  if (!buffer) return null;
  const loop = new Loop(ctx, effects, FADE);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.Q.value = 0.4;
  const g = ctx.createGain();
  src.connect(tone).connect(g).connect(loop.input);
  // It stands still while nobody hears it and goes on from there. Never the same piece of it again, or short putts would all sound alike.
  src.start(0, Math.random() * buffer.duration);
  return { name, loop, loud: new Glide(g.gain, FOLLOW), rate: new Glide(src.playbackRate, FOLLOW), bright: new Glide(tone.frequency, FOLLOW) };
}
type Rolling = NonNullable<ReturnType<typeof make>>;
const made = new Map<SoundName, Rolling>();

function start(m: Mixer, { name }: Voice): Rolling | null {
  const r = made.get(name) ?? make(m, name);
  if (!r) return null;
  made.set(name, r);
  if (r.loop.start()) {
    r.loud.set(0);
    r.bright.set(600);
  }
  return r;
}

let running: Rolling | null = null;

/** Called every frame while a ball is on its way, with null whenever it does not roll. */
export function rollBall(on: Footing | null, speed = 0): void {
  const m = mixer();
  const voice = on && on !== "water" && speed > STILL ? VOICES[on] : null;
  if (running && (!m || running.name !== voice?.name)) {
    running.loop.stop();
    running = null;
  }
  if (!m || !voice || m.ctx.state !== "running") return;
  running ??= start(m, voice);
  if (!running) return;
  const { loud, rate, bright } = rollAt(speed, now);
  const t = m.ctx.currentTime;
  running.loud.to(voice.gain * loud, t);
  running.rate.to(rate, t);
  running.bright.to(voice.top[0] + (voice.top[1] - voice.top[0]) * bright, t);
}
