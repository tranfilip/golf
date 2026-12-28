import type { SoundName } from "./synth.ts";

/**
 * Real recordings, served from public/sounds. An effect listed here is played from its files, one of them picked
 * at random each time. Everything else, and everything that has not loaded yet, is computed by synth.ts.
 *
 * To replace a computed sound: put the files into public/sounds, run `npm run stamp`, add a line with the name of the effect and
 * write the source and the licence into CREDITS.md. The knock should start within the first few milliseconds of
 * the file and its peak should be close to full scale, the volume in the game is set in sound.ts. Knocks are WAV
 * files, MP3 puts a short silence in front of the sound and the picture would run ahead of it. A sound without an end (see
 * LOOPS in synth.ts) has a single file, whose end is faded into its beginning when it is loaded.
 */
export const RECORDINGS: Partial<Record<SoundName, string[]>> = {
  swing: ["swing.mp3"],
  driver: ["driver-1.wav", "driver-2.wav"],
  iron: ["iron-1.wav", "iron-2.wav", "iron-3.wav"],
  wedge: ["wedge-1.wav", "wedge-2.wav", "wedge-3.wav"],
  putter: ["putter-1.wav", "putter-2.wav", "putter-3.wav", "putter-4.wav"],
  // Single knocks of a ball that falls into a real cup. The game plays one for each contact the physics reports.
  rim: ["cup-wall-2.wav", "cup-wall-4.wav"],
  rattle: ["cup-wall-1.wav", "cup-wall-2.wav", "cup-wall-3.wav", "cup-wall-4.wav"],
  bottom: ["cup-bottom-1.wav", "cup-bottom-2.wav", "cup-bottom-3.wav"],
  scrape: ["scrape-1.wav", "scrape-2.wav", "scrape-3.wav"],
  path: ["path-1.wav", "path-2.wav", "path-3.wav", "path-4.wav"],
  gravel: ["gravel-1.wav", "gravel-2.wav", "gravel-3.wav", "gravel-4.wav"],
  stone: ["stone-1.wav", "stone-2.wav", "stone-3.wav", "stone-4.wav"],
  leaves: ["leaves-1.mp3", "leaves-2.mp3", "leaves-3.mp3"],
  splash: ["splash-1.mp3", "splash-2.mp3", "splash-3.mp3"],
  puddle: ["puddle-1.mp3", "puddle-2.mp3", "puddle-3.mp3"],
  step: ["step-1.mp3", "step-2.mp3", "step-3.mp3", "step-4.mp3"],
  stepPath: ["step-path-1.mp3", "step-path-2.mp3", "step-path-3.mp3"],
  stepGravel: ["step-gravel-1.mp3", "step-gravel-2.mp3", "step-gravel-3.mp3", "step-gravel-4.mp3"],
  stepSand: ["step-sand-1.mp3", "step-sand-2.mp3", "step-sand-3.mp3", "step-sand-4.mp3"],
  stepWood: ["step-wood-1.mp3", "step-wood-2.mp3", "step-wood-3.mp3", "step-wood-4.mp3"],
  stepWet: ["step-wet-1.mp3", "step-wet-2.mp3", "step-wet-3.mp3", "step-wet-4.mp3"],
  stepSnow: ["step-snow-1.mp3", "step-snow-2.mp3", "step-snow-3.mp3"],
  tyreGravel: ["tyre-gravel.mp3"],
  bagOut: ["bag-out-1.mp3", "bag-out-2.mp3", "bag-out-3.mp3"],
  bagIn: ["bag-in-1.mp3", "bag-in-2.mp3", "bag-in-3.mp3"],
  cover: ["cover-1.mp3", "cover-2.mp3", "cover-3.mp3"],
  // Single phrases with silence around them. A recording that runs on would bring its own hiss along.
  bird: ["bird-1.mp3", "bird-2.mp3", "bird-3.mp3", "bird-4.mp3", "bird-5.mp3", "bird-6.mp3"],
  owl: ["owl-1.mp3", "owl-2.mp3"],
  cricket: ["cricket-1.mp3", "cricket-2.mp3", "cricket-3.mp3", "cricket-4.mp3"],
  duck: ["duck-1.mp3", "duck-2.mp3", "duck-3.mp3"],
  rainLeaves: ["rain-leaves.mp3"],
  rainRoof: ["rain-roof.mp3"],
  brook: ["brook.mp3"],
  waves: ["waves.mp3"],
};

/**
 * Music in the background, served from public/music and played one after the other, over and over. To change it, put
 * other files there and name them here. They should be about equally loud (−20 LUFS), begin at once and end in a fading
 * tone, the next one starts 2.5 seconds before the end. Source and licence belong into CREDITS.md.
 */
export const TRACKS = ["balance.mp3", "bluebonnet.mp3", "forget-me-not.mp3"];
