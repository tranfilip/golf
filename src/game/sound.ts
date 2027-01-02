/** Everything the game itself does to be heard. Music and surroundings have files of their own, see music.ts and ambience.ts. */
import type { Channel } from "@/lib/storage";
import { chirp, outdoors, surroundings, weather, wetness } from "./ambience";
import { load, take, takes } from "./bank";
import { driveCart } from "./cartsound";
import { clubById, type ClubId, type ClubKind } from "./clubs";
import type { Footing } from "./footing";
import { clamp } from "./geom";
import { isHeard, mixer } from "./mixer";
import { rollBall } from "./rollsound";
import type { SoundName } from "./synth";
import { speak } from "./voices";

/** The take of each sound that was heard last, so that the same one never comes twice in a row. */
const last = new Map<SoundName, number>();

type How = {
  gain: number;
  /** Seconds from now. */
  at?: number;
  /** Speed of the tape: higher and shorter above 1. */
  rate?: number;
  /** Everything above this frequency is dulled, soft knocks have no edge. */
  top?: number;
  /** How far the pitch may be off, as a share. */
  loose?: number;
};

function play(name: SoundName, { gain, at = 0, rate = 1, top, loose = 0.025 }: How): void {
  const m = mixer();
  // Nothing may pile up while the sound is off, it would all be heard at once later.
  if (!m || gain < 0.004 || !isHeard("effects")) return;
  const a = m.ctx;
  void load();
  const count = takes(name);
  let n = Math.floor(Math.random() * count);
  if (count > 1 && n === last.get(name)) n = (n + 1) % count;
  const buffer = take(name, n);
  if (!buffer) return;
  last.set(name, n);
  const { src, tone, g } = speak(m.effects, buffer, !!top);
  src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * loose);
  g.gain.value = Math.min(1, gain);
  if (top) {
    tone.Q.value = 0.5;
    tone.frequency.value = Math.min(top, a.sampleRate * 0.45);
  }
  src.start(a.currentTime + Math.max(0, at));
}

const HITS: Record<ClubKind, SoundName> = { wood: "driver", iron: "iron", wedge: "wedge", putter: "putter" };

/** Landings: which sound, how loud, and what is left of it above which frequency. */
const LANDINGS: Record<Exclude<Footing, "water">, { name: SoundName; gain: number; top?: number; rate?: number }> = {
  lawn: { name: "turf", gain: 1, top: 6000 },
  green: { name: "green", gain: 0.85, top: 3600 },
  rough: { name: "rough", gain: 0.62 },
  sand: { name: "bunker", gain: 1 },
  hard: { name: "path", gain: 0.75 },
  gravel: { name: "gravel", gain: 1.2 },
  dirt: { name: "dirt", gain: 0.9 },
  wood: { name: "plank", gain: 1.05 },
  ice: { name: "path", gain: 0.6, rate: 1.35 },
  snow: { name: "bunker", gain: 0.55, top: 1700 },
};
/** Steps, given for somebody who walks. */
const STEPS: Record<Footing, { name: SoundName; gain: number; top?: number; rate?: number }> = {
  lawn: { name: "step", gain: 0.08 },
  green: { name: "step", gain: 0.05, top: 2600 },
  rough: { name: "step", gain: 0.1, rate: 0.94 },
  sand: { name: "stepSand", gain: 0.15 },
  hard: { name: "stepPath", gain: 0.13 },
  gravel: { name: "stepGravel", gain: 0.1 },
  dirt: { name: "stepPath", gain: 0.12, top: 1800, rate: 0.9 },
  wood: { name: "stepWood", gain: 0.12 },
  ice: { name: "stepPath", gain: 0.05, rate: 1.15 },
  snow: { name: "stepSnow", gain: 0.1 },
  water: { name: "puddle", gain: 0.12, rate: 0.85 },
};
/** How much the pitch of things changes that are heard over and over, up and down. */
const LOOSE = 0.07;
/** Rain from which on the ground is soaked, see `wetness`. */
const SOAKED = 0.2;
/** Ground on which no film of water can be heard. */
const isSolid = (on: Footing) => on === "wood" || on === "ice" || on === "snow" || on === "sand";

const relay = (on: boolean) => play("relay", { gain: on ? 0.14 : 0.1, rate: on ? 1 : 0.84 });

export const sound = {
  /** Gets all samples before the first of them is heard, so that nothing has to be computed in the middle of a stroke. */
  ready() {
    if (isHeard("effects") || isHeard("ambience")) void load();
  },

  tick: () => play("tick", { gain: 0.16 }),

  /** The club through the air, loudest just before it meets the ball. */
  swing(club: ClubId, power: number, impactIn: number) {
    if (club === "putter" || power < 0.25) return;
    const rate = (clubById(club).kind === "wood" ? 1.05 : 0.95) + power * 0.25;
    play("swing", { gain: 0.1 + 0.3 * power * power, rate, at: impactIn - 0.2 / rate });
  },

  /** The club moves without a ball in its way: a waggle before the stroke. Only air, slow and very quiet. */
  waggle(club: ClubId) {
    if (club !== "putter") play("swing", { gain: 0.03, rate: 0.72, top: 1500, loose: LOOSE });
  },

  /** @param on what lies under the ball, and whether that is a `puddle` */
  hit(club: ClubId, power: number, on: Footing, puddle = false) {
    if (puddle && club !== "putter") play("puddle", { gain: 0.14 + 0.36 * power, rate: 0.95 });
    if (club === "putter") return play("putter", { gain: 0.2 + 0.4 * power, top: 3500 + 9000 * power });
    const how = { gain: 0.34 + 0.6 * power, top: 4500 + 15000 * power };
    if (on === "sand") return play("sand", how);
    // Long irons ring a little lower than short ones, the solid heads of fairway woods lower than the driver.
    const { kind, loft } = clubById(club);
    play(HITS[kind], { ...how, rate: kind === "iron" ? 0.95 + (loft - 26) * 0.008 : kind === "wedge" ? 1.02 - (loft - 45) * 0.006 : club === "driver" ? 1 : 0.9 });
    // Whatever the head meets around the ball.
    if (on === "rough") play("grassCut", { gain: 0.06 + 0.2 * power, loose: LOOSE });
    else if (on === "hard" || on === "ice") play("scrape", { gain: 0.03 + 0.12 * power, loose: LOOSE });
    else if (on === "gravel" || on === "dirt") {
      play("scrape", { gain: 0.02 + 0.07 * power, top: 5200, loose: LOOSE });
      play("gravel", { gain: (on === "gravel" ? 0.12 : 0.05) + 0.2 * power, at: 0.012, rate: 0.9, loose: LOOSE });
    } else if (on === "wood") play("plank", { gain: 0.08 + 0.2 * power, rate: 0.85, loose: LOOSE });
    else if (on === "snow") play("bunker", { gain: 0.1 + 0.2 * power, top: 2400, loose: LOOSE });
  },

  /** The ball comes down. In a `puddle` the water is heard instead, see there, and hardly anything of the ground. */
  land(on: Footing, speed: number, puddle = false) {
    if (on === "water") return;
    const { name, gain, top, rate } = LANDINGS[on];
    const loud = clamp(0.05 + speed * 0.032, 0, 0.75) * gain;
    play(name, { gain: loud * (puddle ? 0.3 : 1), top, rate, loose: LOOSE });
    // Soaked ground gives a small wet smack, no splash.
    if (!puddle && speed > 2.5 && wetness() > SOAKED && !isSolid(on)) play("stepWet", { gain: loud * 0.3, rate: 1.3, loose: LOOSE });
  },
  /** Into a puddle, from the air or rolling. The faster, the louder and the deeper. */
  puddle: (speed: number) => play("puddle", { gain: clamp(0.1 + speed * 0.045, 0, 0.9), top: 2600 + speed * 700, rate: clamp(1.2 - speed * 0.014, 0.86, 1.2), loose: LOOSE }),
  /** Called every frame while a ball is on its way, with null whenever it does not roll. */
  roll: rollBall,

  /** Leaves and twigs, and the knock if the ball has met the `trunk`. */
  tree(speed: number, trunk: boolean) {
    const hard = clamp(speed / 26, 0, 1);
    play("leaves", { gain: (trunk ? 0.14 : 0.2) + 0.34 * hard, loose: LOOSE });
    if (trunk) play("trunk", { gain: 0.14 + 0.56 * hard, top: 2600 + 6000 * hard, loose: LOOSE });
  },
  /** Ball against a rock or a wall. */
  rock: (speed: number) => play("stone", { gain: clamp(0.12 + speed * 0.03, 0, 0.9), top: 3600 + speed * 520, loose: LOOSE }),
  splash: () => play("splash", { gain: 1, loose: LOOSE }),
  lava: () => play("lava", { gain: 0.9, loose: LOOSE }),
  cloud: () => play("cloud", { gain: 0.7, loose: LOOSE }),
  spring: (speed: number) => play("spring", { gain: clamp(0.3 + speed * 0.02, 0, 0.85), loose: LOOSE }),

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

  /** A foot comes down. Running is louder than walking. */
  step(pace: number, on: Footing, puddle = false) {
    const run = pace > 3 ? 1.6 : 1;
    if (puddle) return play("puddle", { gain: 0.11 * run, rate: 0.9, loose: LOOSE });
    const { name, gain, top, rate = 1 } = STEPS[on];
    const wet = wetness() > SOAKED && !isSolid(on) && on !== "water";
    // On soaked grass hardly anything else is left, on a hard path only a film of water joins in.
    const soaked = wet && on !== "hard" && on !== "gravel";
    play(name, { gain: gain * run * (soaked ? 0.5 : 1), top, rate, loose: LOOSE });
    if (wet) play("stepWet", { gain: (soaked ? 0.13 : 0.06) * run, loose: LOOSE });
  },

  /** The floor of the cart takes a foot. */
  board: () => play("stepPath", { gain: 0.16, top: 1300, rate: 0.8, loose: LOOSE }),
  /** The seat of the cart gives way under the golfer. */
  sit: () => play("creak", { gain: 0.15 }),
  /** And comes back up when he leaves it. */
  rise: () => play("creak", { gain: 0.09, rate: 1.22 }),

  /** A club is pulled out of the bag or put back into it. */
  bag: (out: boolean) => play(out ? "bagOut" : "bagIn", { gain: out ? 0.13 : 0.2, loose: LOOSE }),
  /** A headcover comes off or goes on again. */
  cover: (off: boolean) => play("cover", { gain: 0.11, rate: off ? 1.06 : 0.92, loose: LOOSE }),

  /** Called every frame with the speed of the cart in m/s, what it drives on and whether the golfer is at it. */
  cart: (speed: number, on: Footing = "rough", aboard = false) =>
    driveCart(speed, on, aboard, relay),

  outdoors,
  weather,
  surroundings,

  /** Lets the player hear what a slider does. The music can be heard anyway. */
  preview(channel: Channel) {
    const m = mixer();
    if (channel === "ambience") {
      void load();
      if (m && isHeard("ambience")) chirp(m);
    } else if (channel !== "music") play("tick", { gain: 0.16 });
  },

  /** @param soon seconds from now until its time has come */
  fanfare: (good: boolean, soon = 0) => play(good ? "good" : "poor", { gain: good ? 0.34 : 0.3, at: soon + 0.2 }),

  /** For an achievement, once the result of the hole has died away. */
  award: () => play("award", { gain: 0.26 }),

  /** For a hole in one, an albatross or an eagle: horns and people clapping. */
  triumph(soon = 0) {
    play("triumph", { gain: 0.42, at: soon + 0.1 });
    play("applause", { gain: 0.5, at: soon + 0.35 });
    play("applause", { gain: 0.34, at: soon + 1.9 });
  },
};
