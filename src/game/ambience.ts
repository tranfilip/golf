/**
 * What one hears around the course: single birds, gusts of wind and soft rain. Nothing of it goes on all the time
 * except the rain while it rains, between two birds or two gusts there is silence.
 */
import { load, take, takes } from "./bank";
import { clamp } from "./geom";
import { mixer, type Mixer } from "./mixer";

const BIRD = 0.2;
const RAIN = 0.24;
const GUST = 0.32;
/** Seconds of silence between two of them, at least and at most. */
const BIRDS_APART = [3, 11] as const;
const GUSTS_APART = [14, 34] as const;
/** Wind weaker than this, in metres a second, is not heard. */
const CALM = 2.5;

/** What the weather lets one hear: how hard it rains and how many birds still sing, both from 0 to 1, and the speed of the wind. */
const air = { rain: 0, birds: 1, wind: 0 };
let wanted = false;
/** Everything out there runs through one gate, so that it falls silent when the player leaves the course. */
let gate: GainNode | null = null;
let rain: { src: AudioBufferSourceNode; g: GainNode } | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let bird = 0;
let gust = 0;
let last = -1;

const between = ([a, b]: readonly [number, number]) => a + Math.random() * (b - a);

/** One bird somewhere around the player, sometimes near, mostly far away. */
export function chirp(m: Mixer, out: AudioNode = m.ambience): void {
  const { ctx } = m;
  let n = Math.floor(Math.random() * takes("bird"));
  if (n === last) n = (n + 1) % takes("bird");
  last = n;
  const near = Math.random() ** 1.5;
  const src = ctx.createBufferSource();
  src.buffer = take("bird", n);
  src.playbackRate.value = 0.94 + Math.random() * 0.12;
  const dull = ctx.createBiquadFilter();
  dull.type = "lowpass";
  dull.frequency.value = 3800 + near * 7000;
  const g = ctx.createGain();
  g.gain.value = BIRD * (0.3 + 0.7 * near);
  const side = ctx.createStereoPanner();
  side.pan.value = Math.random() * 1.6 - 0.8;
  src.connect(dull).connect(g).connect(side).connect(out);
  src.start();
}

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

/** Brings the rain to where the weather wants it. */
function pour(): void {
  const m = mixer();
  if (!m || !gate) return;
  if (!rain && wanted && air.rain > 0) {
    const src = m.ctx.createBufferSource();
    src.buffer = take("rain");
    src.loop = true;
    const g = m.ctx.createGain();
    g.gain.value = 0;
    src.connect(g).connect(gate);
    src.start();
    rain = { src, g };
  }
  rain?.g.gain.setTargetAtTime(RAIN * air.rain, m.ctx.currentTime, 0.8);
}

/** Looks twice a second whether it is time for the next bird or gust. */
function listen(): void {
  const m = mixer();
  if (!m || m.ctx.state !== "running") return;
  const t = m.ctx.currentTime;
  if (!gate) {
    gate = m.ctx.createGain();
    gate.gain.value = 0;
    gate.connect(m.ambience);
    [bird, gust] = [t + 1.5 + Math.random() * 2, t + 4 + Math.random() * 8];
    gate.gain.setTargetAtTime(1, t, 0.6);
    pour();
  }
  if (t >= bird) {
    if (Math.random() < air.birds) chirp(m, gate);
    bird = t + between(BIRDS_APART);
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
  rain?.src.stop(t + 2);
  setTimeout(() => was.disconnect(), 2500);
  gate = rain = null;
}

/** How hard it rains, from 0 to 1. */
export const wetness = () => air.rain;

/** Called every frame with the weather of the picture. */
export function weather(rain: number, birds: number, wind: number): void {
  const same = Math.abs(rain - air.rain) < 0.02 && !!rain === !!air.rain;
  [air.birds, air.wind] = [birds, wind];
  if (same) return;
  air.rain = rain;
  pour();
}
