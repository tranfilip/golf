/** Everything the game itself does to be heard. Music and surroundings have files of their own, see music.ts and ambience.ts. */
import type { Channel } from "@/lib/storage";
import { chirp, outdoors, weather, wetness } from "./ambience";
import { load, take, takes } from "./bank";
import { driveCart } from "./cartsound";
import { clubById, type ClubId, type ClubKind } from "./clubs";
import { clamp } from "./geom";
import { isHeard, mixer } from "./mixer";
import { Surf, type SurfId } from "./surface";
import type { SoundName } from "./synth";

let last = -1;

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
  const m = mixer();
  // Nothing may pile up while the sound is off, it would all be heard at once later.
  if (!m || gain < 0.004 || !isHeard("effects")) return;
  const a = m.ctx;
  void load();
  const count = takes(name);
  let n = Math.floor(Math.random() * count);
  if (count > 1 && n === last) n = (n + 1) % count;
  last = n;
  const src = a.createBufferSource();
  src.buffer = take(name, n);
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
  g.connect(m.effects);
  src.start(a.currentTime + Math.max(0, at));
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
    if (wetness() > 0.2 && speed > 2.5) play("splash", { gain: gain * 0.3, rate: 1.5 });
    if (surface === Surf.Bunker) play("bunker", { gain });
    else if (surface === Surf.Path) play("path", { gain: gain * 0.8 });
    else if (surface === Surf.Ice) play("path", { gain: gain * 0.8, rate: 1.35 });
    else play("turf", { gain, top: surface === Surf.Green || surface === Surf.Fringe ? 2600 : 6000 });
  },

  tree: () => play("leaves", { gain: 0.5 }),
  /** Ball against a rock or a wall: the knock of a path, harder and duller. */
  rock: (speed: number) => play("path", { gain: clamp(0.12 + speed * 0.03, 0, 0.9), top: 2200 + speed * 260, rate: 0.78 }),
  splash: () => play("splash", { gain: 0.65 }),

  // The cup. A slow ball knocks softly and dully, a fast one bright and loud.
  rim: (speed: number) => play("rim", { gain: clamp(0.1 + speed * 0.28, 0, 0.7), top: 3500 + speed * 4500, rate: 1.16 }),
  rattle: (speed: number) => play("rattle", { gain: clamp(0.12 + speed * 0.32, 0, 0.75), top: 3500 + speed * 5000, rate: 0.96 + Math.random() * 0.12 }),
  bottom: (speed: number) => play("bottom", { gain: clamp(0.14 + speed * 0.34, 0, 0.95), top: 3200 + speed * 4200 }),

  /** Ball against the pole. A slow putt only taps it, a fast ball sounds louder, sharper and higher. At its `foot` the cup dulls it. */
  pole(speed: number, foot: boolean) {
    const hard = 1 - Math.exp(-speed / 6);
    if (foot) play("poleFoot", { gain: 0.07 + 0.6 * hard, top: 1900 + 4500 * hard, rate: 0.92 + 0.2 * hard });
    else play("pole", { gain: 0.06 + 0.72 * hard, top: 4000 + 14000 * hard, rate: 0.88 + 0.26 * hard });
    // The shiver has to climb up to the cloth first.
    play("flap", { gain: 0.015 + 0.12 * hard, at: 0.03, rate: 0.94 + 0.12 * hard });
  },

  step: (pace: number) => play("step", { gain: pace > 3 ? 0.13 : 0.08 }),

  /** The seat of the cart gives way under the golfer. */
  sit: () => play("creak", { gain: 0.15 }),

  /** Called every frame with the speed of the cart in m/s, what it drives on and whether the golfer is at it. */
  cart: (speed: number, surface: SurfId = Surf.Rough, aboard = false) =>
    driveCart(speed, surface === Surf.Path, aboard, (on) => play("relay", { gain: on ? 0.14 : 0.1, rate: on ? 1 : 0.84 })),

  outdoors,
  weather,

  /** Lets the player hear what a slider does. The music can be heard anyway. */
  preview(channel: Channel) {
    const m = mixer();
    if (channel === "ambience") {
      void load();
      if (m && isHeard("ambience")) chirp(m);
    } else if (channel !== "music") play("tick", { gain: 0.16 });
  },

  fanfare: (good: boolean) => play(good ? "good" : "poor", { gain: good ? 0.34 : 0.3, at: 0.2 }),

  /** For a hole in one, an albatross or an eagle: horns and people clapping. */
  triumph() {
    play("triumph", { gain: 0.42, at: 0.1 });
    play("applause", { gain: 0.5, at: 0.35 });
    play("applause", { gain: 0.34, at: 1.9 });
  },
};
