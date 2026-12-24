/** Plays the effects. Where they come from, a file or synth.ts, makes no difference here. */
import { useSettings } from "@/lib/settings";
import { clubById, type ClubId, type ClubKind } from "./clubs";
import { clamp } from "./geom";
import { RECORDINGS } from "./recordings";
import { Surf, type SurfId } from "./surface";
import { SOUNDS, synth, type SoundName } from "./synth";
import type { Bake, Baked } from "./synth.worker";

const TAKES = 3;
const BIRDS = 0.09;
const RAIN = 0.2;

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
const files = new Map<SoundName, AudioBuffer[]>();
const made = new Map<string, AudioBuffer>();
let last = -1;

/** The loops that run while a hole is on the screen. */
let place: { birds: GainNode; motor: GainNode; pace: AudioParam; rain: GainNode | null } | null = null;
let wanted = false;
/** What the weather lets one hear: how hard it rains and how many birds still sing, both from 0 to 1. */
const air = { rain: 0, birds: 1 };

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !window.AudioContext || !useSettings.getState().sound) return null;
  if (!ctx) {
    ctx = new AudioContext();
    // Several knocks at once must not crackle.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.ratio.value = 12;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    limit.connect(ctx.destination);
    out = limit;
    void load(ctx);
    document.addEventListener("visibilitychange", follow);
    useSettings.subscribe(follow);
    // Phones let a page speak only after a touch.
    for (const e of ["pointerup", "keydown"]) window.addEventListener(e, follow);
  }
  if (ctx.state !== "running" && !document.hidden) void ctx.resume();
  return ctx;
}

function follow(): void {
  if (!ctx) return;
  if (document.hidden || !useSettings.getState().sound) void ctx.suspend();
  else if (ctx.state !== "running") void ctx.resume();
}

async function load(a: AudioContext): Promise<void> {
  await Promise.all(
    Object.entries(RECORDINGS).map(async ([name, list]) => {
      try {
        const takes = await Promise.all(
          list.map(async (f) => {
            const r = await fetch(`/sounds/${f}`);
            if (!r.ok) throw new Error(f);
            return a.decodeAudioData(await r.arrayBuffer());
          }),
        );
        files.set(name as SoundName, takes);
      } catch {
        // The computed version stays in use.
      }
    }),
  );
  if (wanted) start();
  bake(a);
}

/** Has everything that is not a file computed ahead by a worker. What it has not sent yet is made when it is needed. */
function bake(a: AudioContext): void {
  const list = SOUNDS.filter((name) => !files.has(name)).flatMap((name) => Array.from({ length: name === "motor" || name === "rain" ? 1 : TAKES }, (_, n): [SoundName, number] => [name, n]));
  try {
    const worker = new Worker(new URL("./synth.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { name, take, data } }: MessageEvent<Baked>) => {
      if (!made.has(name + take)) made.set(name + take, buffer(a, data));
    };
    worker.onerror = () => worker.terminate();
    worker.postMessage({ rate: a.sampleRate, list } satisfies Bake);
  } catch {
    // Without workers each sound is computed the first time it is heard.
  }
}

function buffer(a: AudioContext, data: Float32Array<ArrayBuffer>): AudioBuffer {
  const b = a.createBuffer(1, data.length, a.sampleRate);
  b.copyToChannel(data, 0);
  return b;
}

function take(a: AudioContext, name: SoundName, n: number): AudioBuffer {
  const real = files.get(name);
  if (real) return real[n % real.length];
  const key = name + n;
  let b = made.get(key);
  if (!b) {
    b = buffer(a, synth(name, a.sampleRate, n));
    made.set(key, b);
  }
  return b;
}

type How = {
  gain: number;
  /** Seconds from now. */
  at?: number;
  /** Speed of the tape: higher and shorter above 1. */
  rate?: number;
  /** Everything above this frequency is dulled, soft knocks have no edge. */
  top?: number;
};

function play(name: SoundName, { gain, at = 0, rate = 1, top }: How): void {
  const a = audio();
  if (!a || !out || gain < 0.004) return;
  const count = files.get(name)?.length ?? TAKES;
  let n = Math.floor(Math.random() * count);
  if (count > 1 && n === last) n = (n + 1) % count;
  last = n;
  const src = a.createBufferSource();
  src.buffer = take(a, name, n);
  src.playbackRate.value = rate * (0.975 + Math.random() * 0.05);
  const g = a.createGain();
  g.gain.value = Math.min(1, gain);
  if (top) {
    const f = a.createBiquadFilter();
    f.type = "lowpass";
    f.Q.value = 0.5;
    f.frequency.value = Math.min(top, a.sampleRate * 0.45);
    src.connect(f).connect(g);
  } else src.connect(g);
  g.connect(out);
  src.start(a.currentTime + Math.max(0, at));
}

/** A sound that goes on and on, silent at first. */
function loop(a: AudioContext, name: SoundName) {
  const src = a.createBufferSource();
  src.buffer = take(a, name, 0);
  src.loop = true;
  const g = a.createGain();
  g.gain.value = 0;
  src.connect(g).connect(out!);
  src.start();
  return { src, g };
}

/** Starts the birds and the motor of the cart, the motor is silent until it drives. */
function start(): void {
  const a = audio();
  if (!a || !out || place) return;
  const [birds, motor] = [loop(a, "birds"), loop(a, "motor")];
  place = { birds: birds.g, motor: motor.g, pace: motor.src.playbackRate, rain: null };
  breathe(1.5);
}

/** Brings birds and rain to where the weather wants them. */
function breathe(soft: number): void {
  if (!place || !ctx) return;
  if (air.rain > 0 && wanted && !place.rain) place.rain = loop(ctx, "rain").g;
  place.birds.gain.setTargetAtTime(wanted ? BIRDS * air.birds : 0, ctx.currentTime, soft);
  place.rain?.gain.setTargetAtTime(wanted ? RAIN * air.rain : 0, ctx.currentTime, soft);
}

const HITS: Record<ClubKind, SoundName> = { wood: "driver", iron: "iron", wedge: "wedge", putter: "putter" };

export const sound = {
  tick: () => play("tick", { gain: 0.16 }),

  /** The club through the air, loudest just before it meets the ball. */
  swing(club: ClubId, power: number, impactIn: number) {
    if (club === "putter" || power < 0.25) return;
    const rate = (clubById(club).kind === "wood" ? 1.05 : 0.95) + power * 0.25;
    play("swing", { gain: 0.1 + 0.3 * power * power, rate, at: impactIn - 0.2 / rate });
  },

  hit(club: ClubId, power: number, lie: SurfId) {
    if (club === "putter") return play("putter", { gain: 0.2 + 0.4 * power, top: 3500 + 9000 * power });
    const how = { gain: 0.34 + 0.6 * power, top: 4500 + 15000 * power };
    if (lie === Surf.Bunker) return play("sand", how);
    // Long irons ring a little lower than short ones, the solid heads of fairway woods lower than the driver.
    const { kind, loft } = clubById(club);
    play(HITS[kind], { ...how, rate: kind === "iron" ? 0.95 + (loft - 26) * 0.008 : kind === "wedge" ? 1.02 - (loft - 45) * 0.006 : club === "driver" ? 1 : 0.9 });
  },

  land(surface: SurfId, speed: number) {
    const gain = clamp(0.05 + speed * 0.032, 0, 0.75);
    // Water jumps out of the wet ground.
    if (air.rain > 0.2 && speed > 2.5) play("splash", { gain: gain * 0.3, rate: 1.5 });
    if (surface === Surf.Bunker) play("bunker", { gain });
    else if (surface === Surf.Path) play("path", { gain: gain * 0.8 });
    else play("turf", { gain, top: surface === Surf.Green || surface === Surf.Fringe ? 2600 : 6000 });
  },

  tree: () => play("leaves", { gain: 0.5 }),
  splash: () => play("splash", { gain: 0.65 }),

  // The cup. A slow ball knocks softly and dully, a fast one bright and loud.
  rim: (speed: number) => play("rim", { gain: clamp(0.1 + speed * 0.28, 0, 0.7), top: 3500 + speed * 4500, rate: 1.16 }),
  rattle: (speed: number) => play("rattle", { gain: clamp(0.12 + speed * 0.32, 0, 0.75), top: 3500 + speed * 5000, rate: 0.96 + Math.random() * 0.12 }),
  bottom: (speed: number) => play("bottom", { gain: clamp(0.14 + speed * 0.34, 0, 0.95), top: 3200 + speed * 4200 }),
  pole: (speed: number) => play("pole", { gain: clamp(0.15 + speed * 0.1, 0, 0.8), top: 3000 + speed * 2500 }),

  step: (pace: number) => play("step", { gain: pace > 3 ? 0.13 : 0.08 }),

  /** Called every frame with the speed of the cart in m/s. */
  cart(speed: number) {
    if (!place || !ctx) return;
    const v = Math.abs(speed);
    place.motor.gain.setTargetAtTime(v < 0.15 ? 0 : Math.min(0.16, 0.05 + v * 0.011), ctx.currentTime, 0.09);
    place.pace.setTargetAtTime(0.55 + Math.min(v, 14) * 0.075, ctx.currentTime, 0.12);
  },

  /** Birds in the trees while a round is being played. */
  outdoors(on: boolean) {
    wanted = on;
    // A computed bird is only the last resort, so the file gets its time to arrive.
    if (on && audio() && files.size) start();
    if (!place || !ctx) return;
    breathe(on ? 1 : 0.2);
    if (!on) place.motor.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  },

  /** Called every frame with the weather of the picture. */
  weather(rain: number, birds: number) {
    if (Math.abs(rain - air.rain) < 0.02 && Math.abs(birds - air.birds) < 0.02 && !!rain === !!air.rain) return;
    [air.rain, air.birds] = [rain, birds];
    breathe(0.5);
  },

  fanfare: (good: boolean) => play(good ? "good" : "poor", { gain: good ? 0.34 : 0.3, at: 0.2 }),

  /** For a hole in one, an albatross or an eagle: horns and people clapping. */
  triumph() {
    play("triumph", { gain: 0.42, at: 0.1 });
    play("applause", { gain: 0.5, at: 0.35 });
    play("applause", { gain: 0.34, at: 1.9 });
  },
};
