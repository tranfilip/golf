/**
 * Calm music that goes on from the first touch until the page is closed, whatever screen is shown. One track runs into
 * the next: it begins while the last tones of the one before are still fading, on the clock of the sound card.
 */
import { fileUrl } from "@/lib/files";
import { useSettings } from "@/lib/settings";
import { timed } from "@/lib/watcher";
import { decode } from "./bank";
import { isHeard, mixer, type Mixer } from "./mixer";
import { TRACKS } from "./recordings";

/** Seconds two tracks sound together. The files end in a fading tone that is longer than this. */
const OVERLAP = 2.5;
/** The next track is loaded so many seconds before it is needed. Only then, a decoded one takes up 25 to 40 MB. */
const AHEAD = 25;
/** The files hold nothing above half of this, a higher rate would only cost memory. */
const RATE = 24000;
const FADE = 1.2;
/** Seconds until a file that could not be loaded is tried again. */
const RETRY = 20;

type Track = { index: number; buffer: AudioBuffer };
type Playing = Track & { src: AudioBufferSourceNode; /** Time at which the track began or would have begun. */ from: number };

let now: Playing | null = null;
let next: Playing | null = null;
/** Where the music was turned off. It goes on from there. */
let left: (Track & { at: number }) | null = null;
let loading = false;
let failed = -Infinity;

const endOf = (p: Playing) => p.from + p.buffer.duration;

/** Puts a track on the clock of the sound card. */
function cue({ ctx, music }: Mixer, { index, buffer }: Track, start: number, at = 0, fade = 0.05): Playing {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(1, start + fade);
  src.connect(g).connect(music);
  src.start(start, at);
  return { index, buffer, src, from: start - at };
}

async function fetchTrack(index: number, instead: Track | null): Promise<Track | null> {
  loading = true;
  try {
    return { index, buffer: await decode(fileUrl(`/music/${TRACKS[index]}`), RATE) };
  } catch {
    failed = performance.now() / 1000;
    // Without a connection the one that is there simply plays again.
    return instead;
  } finally {
    loading = false;
  }
}

/** Looks once a second whether something has to be done. */
function check(): void {
  const m = mixer();
  if (!m) return;
  const { ctx } = m;
  if (!isHeard("music")) return stop(m);
  if (now && ctx.currentTime >= endOf(now)) [now, next] = [next, null];
  if (!now && left) {
    now = cue(m, left, ctx.currentTime + 0.05, left.at, FADE);
    left = null;
  }
  if (loading) return;
  if (!now) {
    if (performance.now() / 1000 - failed < RETRY) return;
    void fetchTrack(Math.floor(Math.random() * TRACKS.length), null).then((t) => {
      if (!t) return;
      if (isHeard("music")) now = cue(m, t, ctx.currentTime + 0.05, 0, FADE);
      else left = { ...t, at: 0 };
    });
  } else if (!next && endOf(now) - ctx.currentTime < AHEAD) {
    const last = now;
    void fetchTrack((last.index + 1) % TRACKS.length, last).then((t) => {
      if (!t) return;
      if (now === last) next = cue(m, t, Math.max(endOf(last) - OVERLAP, ctx.currentTime + 0.05));
      // It took longer than the rest of the track before it.
      else if (!now && !left) left = { ...t, at: 0 };
    });
  }
}

function stop({ ctx }: Mixer): void {
  if (!now) return;
  left = { index: now.index, buffer: now.buffer, at: Math.min(Math.max(0, ctx.currentTime - now.from), now.buffer.duration - OVERLAP) };
  // The slider needs a moment to get to zero.
  for (const p of [now, next]) p?.src.stop(ctx.currentTime + 0.2);
  now = next = null;
}

let started = false;
/** Called with the first touch. */
export function startMusic(): void {
  if (started) return;
  started = true;
  check();
  setInterval(() => timed("sounds", check), 1000);
  useSettings.subscribe(check);
}
