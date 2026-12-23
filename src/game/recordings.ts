import type { SoundName } from "./synth.ts";

/**
 * Real recordings, served from public/sounds. An effect listed here is played from its files, one of them picked
 * at random each time. Everything else, and everything that has not loaded yet, is computed by synth.ts.
 *
 * To replace a computed sound: put the files into public/sounds, add a line with the name of the effect and
 * write the source and the licence into CREDITS.md. The knock should start within the first few milliseconds of
 * the file and its peak should be close to full scale, the volume in the game is set in sound.ts.
 */
export const RECORDINGS: Partial<Record<SoundName, string[]>> = {
  swing: ["swing.mp3"],
  step: ["step-1.mp3", "step-2.mp3", "step-3.mp3", "step-4.mp3"],
  birds: ["birds.mp3"],
};
