import type { SoundName } from "./synth.ts";

/**
 * Real recordings, served from public/sounds. An effect listed here is played from its files, one of them picked
 * at random each time. Everything else, and everything that has not loaded yet, is computed by synth.ts.
 *
 * To replace a computed sound: put the files into public/sounds, add a line with the name of the effect and
 * write the source and the licence into CREDITS.md. The knock should start within the first few milliseconds of
 * the file and its peak should be close to full scale, the volume in the game is set in sound.ts. Knocks are WAV
 * files, MP3 puts a short silence in front of the sound and the picture would run ahead of it.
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
  step: ["step-1.mp3", "step-2.mp3", "step-3.mp3", "step-4.mp3"],
  birds: ["birds.mp3"],
};
