/**
 * The desk all sounds run through. Music, effects and the surroundings have a group of their own, so each of them
 * can be turned down or off without touching the others.
 */
import { useSettings } from "@/lib/settings";
import { CHANNELS, type Channel, type Volumes } from "@/lib/storage";
import { timed } from "@/lib/watcher";

export type Group = Exclude<Channel, "master">;
export type Mixer = Record<Group, GainNode> & { ctx: AudioContext };

/** Loudness of each group with its slider at 100 %. With the volumes the game starts with, the effects are as loud as they were made. */
const FULL: Record<Channel, number> = { master: 1, music: 1.4, effects: 1.4, ambience: 2.5 };
/** Ears do not hear half the signal as half as loud, the curve makes the slider feel even. */
const CURVE = 1.5;
/** Seconds in which a volume follows its slider. A jump would be heard as a click. */
const SOFT = 0.03;
/** Milliseconds after the main volume was turned off until the sound card may rest. By then nothing is left to be heard. */
const REST = 350;

/** What the sound of a channel is multiplied by. */
export const gainOf = (channel: Channel, volumes: Volumes): number => {
  const { on, level } = volumes[channel];
  return on ? FULL[channel] * (level / 100) ** CURVE : 0;
};
/** Whether anything of a group can be heard right now. */
export const isHeard = (group: Group): boolean => {
  const { volumes } = useSettings.getState();
  return gainOf("master", volumes) > 0 && gainOf(group, volumes) > 0;
};

let desk: Mixer | null = null;
/** The desk before it is switched on. */
let made: Mixer | null = null;
let master: GainNode;
let rest: ReturnType<typeof setTimeout> | undefined;

/** Null until the player has touched the page or pressed a key, browsers do not let it speak before that. */
export const mixer = (): Mixer | null => desk;

/** Sets the desk up. It stays silent, but opening the sound card takes a phone a while, and that should not fall into the first touch. */
export function setUp(): Mixer {
  if (made) return made;
  timed("sound", () => void (made = build()));
  return made!;
}
function build(): Mixer {
  const ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  // Several knocks at once must not crackle.
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -8;
  limit.ratio.value = 12;
  limit.attack.value = 0.002;
  limit.release.value = 0.12;
  limit.connect(master);
  const group = () => {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(limit);
    return g;
  };
  return { ctx, music: group(), effects: group(), ambience: group() };
}

/** Called with every touch and key. The first one switches the sound on, later ones bring it back if the phone took it away. */
export function wake(): void {
  if (!window.AudioContext) return;
  if (!desk) {
    desk = setUp();
    document.addEventListener("visibilitychange", follow);
    useSettings.subscribe(follow);
    follow();
  } else if (desk.ctx.state !== "running") follow();
}

/** Brings all volumes to where the sliders are. With the main one off, or in a hidden tab, everything stands still. */
function follow(): void {
  if (!desk) return;
  const { ctx } = desk;
  const { volumes } = useSettings.getState();
  for (const c of CHANNELS) (c === "master" ? master : desk[c]).gain.setTargetAtTime(gainOf(c, volumes), ctx.currentTime, SOFT);
  clearTimeout(rest);
  if (document.hidden) void ctx.suspend();
  else if (!gainOf("master", volumes)) rest = setTimeout(() => void ctx.suspend(), REST);
  else if (ctx.state !== "running") void ctx.resume();
}
