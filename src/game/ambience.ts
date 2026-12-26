/**
 * What one hears around the course: birds by day, crickets and an owl at night, ducks on a pond, gusts of wind, rain and
 * running water. Whatever lives calls once and is silent again. Rain goes on while it rains, a brook and the sea are only
 * heard close to them, see surround.ts.
 */
import { load, take, takes } from "./bank";
import { clamp } from "./geom";
import { mixer, type Mixer } from "./mixer";
import type { Surroundings } from "./surround";
import type { SoundName } from "./synth";

const GUST = 0.32;
/** Loudness of everything that goes on for a while, where it is loudest. */
const BEDS = { rain: 0.24, rainLeaves: 0.34, rainRoof: 0.2, brook: 0.28, waves: 0.17 } as const;
type Bed = keyof typeof BEDS;
/** Seconds in which they follow the camera and the weather, and seconds without a sound after which one is taken away. */
const FOLLOW = 0.8;
const LEAVE = 6;
/** Wind weaker than this, in metres a second, is not heard. */
const CALM = 2.5;

/** An animal: how loud it is close by, how much of its pitch may change, and seconds of silence between two calls, at least and at most. */
type Call = { gain: number; loose: number; apart: readonly [number, number]; /** Everything above that is lost, far away and close by. */ top: readonly [number, number] };
const CALLS = {
  bird: { gain: 0.2, loose: 0.06, apart: [3, 11], top: [3800, 10800] },
  cricket: { gain: 0.05, loose: 0.03, apart: [2.5, 8], top: [6000, 12000] },
  owl: { gain: 0.1, loose: 0.04, apart: [24, 65], top: [1500, 3500] },
  duck: { gain: 0.17, loose: 0.06, apart: [9, 28], top: [2500, 8000] },
} as const satisfies Partial<Record<SoundName, Call>>;
type Animal = keyof typeof CALLS;
const ANIMALS = Object.keys(CALLS) as Animal[];
/** Seconds between two gusts. */
const GUSTS_APART = [14, 34] as const;

/** What the weather and the hour let one hear: how hard it rains, how many birds still sing and how many crickets do, all from 0 to 1, how dark it is, and the speed of the wind. */
const air = { rain: 0, birds: 1, crickets: 0, night: 0, wind: 0 };
/** What the camera is next to. */
const QUIET = { near: 0, side: 0 };
let around: Surroundings = { brook: QUIET, sea: QUIET, ducks: QUIET, crowns: 0, roof: 0, wooded: true };
let wanted = false;
/** Everything out there runs through one gate, so that it falls silent when the player leaves the course. */
let gate: GainNode | null = null;
const beds = new Map<Bed, { src: AudioBufferSourceNode; g: GainNode; side: StereoPannerNode; heard: number }>();
let timer: ReturnType<typeof setInterval> | undefined;
/** When the next one calls. */
const next: Record<Animal, number> = { bird: 0, cricket: 0, owl: 0, duck: 0 };
let gust = 0;
const last = new Map<Animal, number>();

const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

/** One call, from somewhere unless it is known from where. `near` goes from 0 to 1. */
function call({ ctx }: Mixer, name: Animal, out: AudioNode, near = Math.random() ** 1.5, from = Math.random() * 1.6 - 0.8): void {
  const { gain, loose, top } = CALLS[name];
  let n = Math.floor(Math.random() * takes(name));
  if (n === last.get(name)) n = (n + 1) % takes(name);
  last.set(name, n);
  const src = ctx.createBufferSource();
  src.buffer = take(name, n);
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * loose;
  const dull = ctx.createBiquadFilter();
  dull.type = "lowpass";
  dull.frequency.value = top[0] + near * (top[1] - top[0]);
  const g = ctx.createGain();
  g.gain.value = gain * (0.3 + 0.7 * near);
  const side = ctx.createStereoPanner();
  side.pan.value = from;
  src.connect(dull).connect(g).connect(side).connect(out);
  src.start();
}

/** One bird somewhere around the player, sometimes near, mostly far away. */
export const chirp = (m: Mixer): void => call(m, "bird", m.ambience);

/** Whether an animal feels like calling right now. */
const calls: Record<Animal, () => boolean> = {
  bird: () => Math.random() < air.birds,
  cricket: () => Math.random() < air.crickets,
  owl: () => around.wooded && air.night > 0.7 && air.rain < 0.3,
  duck: () => around.ducks.near > 0.03 && Math.random() < 1 - 0.8 * air.night,
};

/** The wind rises, holds for a moment and dies down again. */
function blow({ ctx }: Mixer, out: AudioNode): void {
  const strength = clamp((air.wind - CALM) / 5.5, 0.15, 1);
  const t = ctx.currentTime;
  const rise = 1.8 + Math.random() * 1.4;
  const fall = 2.6 + Math.random() * 2;
  const src = ctx.createBufferSource();
  src.buffer = take("wind");
  src.loop = true;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.Q.value = 1.2;
  tone.frequency.setValueAtTime(220, t);
  tone.frequency.linearRampToValueAtTime(340 + 220 * strength, t + rise);
  tone.frequency.linearRampToValueAtTime(200, t + rise + fall);
  const g = ctx.createGain();
  g.gain.setValueCurveAtTime(swell(GUST * strength), t, rise);
  g.gain.setValueCurveAtTime(swell(GUST * strength).reverse(), t + rise + 0.05, fall);
  const side = ctx.createStereoPanner();
  const from = Math.random() - 0.5;
  side.pan.setValueAtTime(from, t);
  side.pan.linearRampToValueAtTime(-from, t + rise + fall);
  src.connect(tone).connect(g).connect(side).connect(out);
  src.start(t, Math.random() * src.buffer.duration);
  src.stop(t + rise + fall + 0.1);
}
const swell = (top: number) => Float32Array.from({ length: 33 }, (_, i) => (top * (1 - Math.cos((Math.PI * i) / 32))) / 2);

/** How loud each of them has to be, from 0 to 1, and from which side it comes. */
const levels = (): Record<Bed, readonly [loud: number, side: number]> => {
  const { brook, sea, crowns, roof } = around;
  return {
    // Leaves and roofs take the rain away from the grass.
    rain: [air.rain * (1 - 0.55 * crowns) * (1 - 0.45 * roof), 0],
    rainLeaves: [air.rain * crowns, 0],
    rainRoof: [air.rain * roof, 0],
    brook: [brook.near, brook.side],
    waves: [sea.near, sea.side],
  };
};

/** Brings everything that goes on to where the weather and the camera want it. */
function settle(): void {
  const m = mixer();
  if (!m || !gate || !wanted) return;
  const t = m.ctx.currentTime;
  for (const [name, [loud, from]] of Object.entries(levels()) as [Bed, readonly [number, number]][]) {
    let bed = beds.get(name);
    if (loud < 0.01 && !bed) continue;
    if (!bed) {
      const src = m.ctx.createBufferSource();
      src.buffer = take(name);
      src.loop = true;
      const g = m.ctx.createGain();
      g.gain.value = 0;
      const side = m.ctx.createStereoPanner();
      side.pan.value = from;
      src.connect(g).connect(side).connect(gate);
      src.start(t, Math.random() * src.buffer.duration);
      beds.set(name, (bed = { src, g, side, heard: t }));
    }
    if (loud >= 0.01) bed.heard = t;
    else if (t - bed.heard > LEAVE) {
      bed.src.stop();
      bed.side.disconnect();
      beds.delete(name);
      continue;
    }
    bed.g.gain.setTargetAtTime(loud < 0.01 ? 0 : BEDS[name] * loud, t, FOLLOW);
    bed.side.pan.setTargetAtTime(from, t, FOLLOW);
  }
}

/** Looks twice a second whether it is time for the next call or gust. */
function listen(): void {
  const m = mixer();
  if (!m || m.ctx.state !== "running") return;
  const t = m.ctx.currentTime;
  if (!gate) {
    gate = m.ctx.createGain();
    gate.gain.value = 0;
    gate.connect(m.ambience);
    for (const name of ANIMALS) next[name] = t + 1.5 + Math.random() * CALLS[name].apart[0];
    gust = t + 4 + Math.random() * 8;
    gate.gain.setTargetAtTime(1, t, 0.6);
  }
  settle();
  for (const name of ANIMALS) {
    if (t < next[name]) continue;
    const { near, side } = around.ducks;
    if (calls[name]()) {
      if (name === "duck") call(m, name, gate, near, side);
      else call(m, name, gate);
    }
    next[name] = t + between(CALLS[name].apart);
  }
  if (t >= gust) {
    if (air.wind > CALM) blow(m, gate);
    gust = t + between(GUSTS_APART);
  }
}

/** Switched on while a round is being played. */
export function outdoors(on: boolean): void {
  if (on === wanted) return;
  wanted = on;
  clearInterval(timer);
  if (on) {
    void load();
    timer = setInterval(listen, 500);
    return;
  }
  const m = mixer();
  if (!m || !gate) return;
  const [was, t] = [gate, m.ctx.currentTime];
  was.gain.cancelScheduledValues(t);
  was.gain.setTargetAtTime(0, t, 0.2);
  for (const { src } of beds.values()) src.stop(t + 2);
  beds.clear();
  setTimeout(() => was.disconnect(), 2500);
  gate = null;
}

/** How hard it rains, from 0 to 1. */
export const wetness = () => air.rain;

/** Called every frame with the weather and the hour of the picture. `night` goes from 0 to 1, no cricket sings while it is `cold`. */
export function weather(rain: number, birds: number, wind: number, night: number, cold: boolean): void {
  [air.rain, air.birds, air.wind, air.night] = [rain, birds, wind, night];
  air.crickets = cold ? 0 : clamp((night - 0.35) / 0.5, 0, 1) * (1 - 0.9 * clamp(rain * 1.5, 0, 1));
}

/** Called a few times a second with what is around the camera. */
export function surroundings(now: Surroundings): void {
  around = now;
}
