/** Keeps the samples of all sounds except the music. Where they come from, a file or synth.ts, makes no difference to whoever plays them. */
import { RECORDINGS } from "./recordings";
import { LOOPS, SOUNDS, synth, type SoundName } from "./synth";
import type { Bake, Baked } from "./synth.worker";

const RATE = 44100;
const TAKES = 3;

const files = new Map<SoundName, AudioBuffer[]>();
const made = new Map<string, AudioBuffer>();
let asked = false;

/** Gets a file ready to be played. This needs no permission from the browser, so it can be done before the first touch. */
export async function decode(url: string, rate = RATE): Promise<AudioBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  return new OfflineAudioContext(1, 1, rate).decodeAudioData(await r.arrayBuffer());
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
  await Promise.all(
    Object.entries(RECORDINGS).map(async ([name, list]) => {
      try {
        files.set(name as SoundName, await Promise.all(list.map(async (f) => {
          const b = await decode(`/sounds/${f}`);
          return LOOPS.includes(name as SoundName) ? buffer(seamless(b.getChannelData(0), RATE)) : b;
        })));
      } catch {
        // The computed version stays in use.
      }
    }),
  );
  bake();
}

/** Has everything that is not a file computed ahead by a worker. What it has not sent yet is made when it is needed. */
function bake(): void {
  const list = SOUNDS.filter((name) => !files.has(name)).flatMap((name) => Array.from({ length: takes(name) }, (_, n): [SoundName, number] => [name, n]));
  try {
    const worker = new Worker(new URL("./synth.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { name, take, data } }: MessageEvent<Baked>) => {
      if (!made.has(name + take)) made.set(name + take, buffer(data));
    };
    worker.onerror = () => worker.terminate();
    worker.postMessage({ rate: RATE, list } satisfies Bake);
  } catch {
    // Without workers each sound is computed the first time it is heard.
  }
}

function buffer(data: Float32Array<ArrayBuffer>): AudioBuffer {
  const b = new AudioBuffer({ length: data.length, sampleRate: RATE });
  b.copyToChannel(data, 0);
  return b;
}

/** How many versions of a sound there are. */
export const takes = (name: SoundName): number => files.get(name)?.length ?? (LOOPS.includes(name) ? 1 : TAKES);

export function take(name: SoundName, n = 0): AudioBuffer {
  const real = files.get(name);
  if (real) return real[n % real.length];
  const key = name + n;
  let b = made.get(key);
  if (!b) {
    b = buffer(synth(name, RATE, n));
    made.set(key, b);
  }
  return b;
}
