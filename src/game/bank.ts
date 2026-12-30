/** Keeps the samples of all sounds except the music. Where they come from, a file or synth.ts, makes no difference to whoever plays them. */
import { report } from "@/lib/report/trap";
import { fileUrl } from "@/lib/files";
import { timed } from "@/lib/watcher";
import { RECORDINGS } from "./recordings";
import { LOOPS, SOUNDS, synth, type SoundName } from "./synth";
import type { Bake, Baked } from "./synth.worker";

const RATE = 44100;
const TAKES = 3;

const files = new Map<SoundName, AudioBuffer[]>();
const made = new Map<string, AudioBuffer>();
let asked = false;

const ears = new Map<number, OfflineAudioContext>();
/** Gets a file ready to be played. This needs no permission from the browser, so it can be done before the first touch. */
export async function decode(url: string, rate = RATE): Promise<AudioBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  let ear = ears.get(rate);
  if (!ear) ears.set(rate, (ear = new OfflineAudioContext(1, 1, rate)));
  return ear.decodeAudioData(await r.arrayBuffer());
}

/** Seconds in which the end of a loop is faded into its beginning, and what is cut off at both ends before: there MP3 adds silence. */
const SEAM = 0.8;
const PAD = 0.07;
/** Makes a recording run into its beginning without a gap or a jump. */
export function seamless(all: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const d = all.subarray(Math.round(PAD * rate), all.length - Math.round(PAD * rate));
  const n = Math.min(Math.round(SEAM * rate), d.length >> 1);
  const keep = d.length - n;
  const out = d.slice(0, keep) as Float32Array<ArrayBuffer>;
  for (let i = 0; i < n; i++) out[i] = d[i] * Math.sqrt(i / n) + d[keep + i] * Math.sqrt(1 - i / n);
  return out;
}

/** Loads the recordings and has everything else computed ahead. */
export async function load(): Promise<void> {
  if (asked || typeof window === "undefined" || !window.OfflineAudioContext) return;
  asked = true;
  // These do not have to wait for the network.
  bake(SOUNDS.filter((name) => !RECORDINGS[name]));
  await Promise.all(
    Object.entries(RECORDINGS).map(async ([name, list]) => {
      try {
        files.set(name as SoundName, await Promise.all(list.map(async (f) => {
          const b = await decode(fileUrl(`/sounds/${f}`));
          return LOOPS.includes(name as SoundName) ? buffer(seamless(b.getChannelData(0), RATE)) : b;
        })));
      } catch {
        // The computed version takes its place.
      }
    }),
  );
  bake(SOUNDS.filter((name) => RECORDINGS[name] && !files.has(name)));
}

/** They are only heard when a hole is over, so everything else goes first. */
const LAST: readonly SoundName[] = ["award", "triumph", "applause", "good", "poor"];

/** Has these sounds computed by a worker. */
function bake(names: SoundName[]): void {
  const list = [...names].sort((a, b) => LAST.indexOf(a) - LAST.indexOf(b)).flatMap((name) => Array.from({ length: takes(name) }, (_, n): [SoundName, number] => [name, n]));
  if (!list.length) return;
  /** Without a worker the page does it, one sound at a time and never while the player waits for one. */
  const alone = () => {
    const next = list.find(([name, n]) => !made.has(name + n));
    if (!next) return;
    keep(...next, synth(next[0], RATE, next[1]));
    setTimeout(alone, APART);
  };
  try {
    const worker = new Worker(new URL("./synth.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<Baked>) =>
      timed("tones", () => {
        const { name, take, data } = e.data;
        keep(name, take, data);
      });
    worker.onerror = (e) => {
      report(e, "synth");
      worker.terminate();
      alone();
    };
    worker.postMessage({ rate: RATE, list } satisfies Bake);
  } catch {
    alone();
  }
}
/** Milliseconds between two sounds that the page has to compute itself. */
const APART = 400;

function keep(name: SoundName, take: number, data: Float32Array<ArrayBuffer>): void {
  if (!made.has(name + take)) made.set(name + take, buffer(data));
}

function buffer(data: Float32Array<ArrayBuffer>): AudioBuffer {
  const b = new AudioBuffer({ length: data.length, sampleRate: RATE });
  b.copyToChannel(data, 0);
  return b;
}

/** How many versions of a sound there are. */
export const takes = (name: SoundName): number => files.get(name)?.length ?? (LOOPS.includes(name) ? 1 : TAKES);

/**
 * One version of a sound, null as long as it is not there yet. It is never computed on the spot: the eleven seconds of rain
 * alone take a phone a tenth of a second, and the picture would stand still for as long.
 */
export function take(name: SoundName, n = 0): AudioBuffer | null {
  const real = files.get(name);
  return real ? real[n % real.length] : (made.get(name + n) ?? made.get(`${name}0`) ?? null);
}
