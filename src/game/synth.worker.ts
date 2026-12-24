/** Computes effects in the background, so that none has to be made in the moment it is heard. */
import { synth, type SoundName } from "./synth.ts";

export type Bake = { rate: number; list: [name: SoundName, take: number][] };
export type Baked = { name: SoundName; take: number; data: Float32Array<ArrayBuffer> };

self.onmessage = ({ data: { rate, list } }: MessageEvent<Bake>) => {
  for (const [name, take] of list) {
    const data = synth(name, rate, take);
    (self as unknown as Worker).postMessage({ name, take, data } satisfies Baked, [data.buffer]);
  }
  self.close();
};
