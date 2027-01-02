/**
 * Stand-ins for recordings. Every effect is computed from what makes the real sound: a knock short enough to be
 * a click, the tones in which the struck thing rings (a hollow driver head, a solid blade, a plastic cup with
 * its column of air) and the noise of whatever gets torn, brushed or splashed. The result is a plain array of
 * samples, so the player treats it exactly like a decoded file. See recordings.ts for how to use real files.
 */
import { rng } from "./geom.ts";

export type SoundName =
  | "swing" | "driver" | "iron" | "wedge" | "putter" | "sand"
  | "rim" | "rattle" | "bottom" | "pole" | "poleFoot" | "flap"
  | "grassCut" | "scrape"
  | "turf" | "green" | "rough" | "bunker" | "path" | "gravel" | "dirt" | "plank" | "stone" | "trunk" | "leaves" | "splash" | "lava" | "cloud" | "spring" | "puddle"
  | "rollGrass" | "rollHard" | "rollGravel" | "rollWood"
  | "step" | "stepPath" | "stepGravel" | "stepSand" | "stepWood" | "stepWet" | "stepSnow"
  | "relay" | "creak" | "tyreGrass" | "tyrePath" | "tyreGravel" | "tyreWood"
  | "bagOut" | "bagIn" | "cover"
  | "bird" | "owl" | "cricket" | "duck" | "wind" | "rain" | "rainLeaves" | "rainRoof" | "brook" | "waves" | "tick" | "good" | "poor" | "triumph" | "applause" | "award";

/** Frequency in Hz, time to fall to a third in milliseconds, loudness. */
type Mode = [hz: number, ms: number, gain: number];

class Tape {
  readonly data: Float32Array<ArrayBuffer>;
  private readonly rate: number;
  private readonly random: () => number;

  constructor(seconds: number, rate: number, random: () => number) {
    this.data = new Float32Array(Math.ceil(seconds * rate));
    this.rate = rate;
    this.random = random;
  }

  /** Rings. Each tone is a pair a little apart, as in any body that is not perfectly even. */
  ring(modes: Mode[], at = 0, gain = 1, spread = 0.012): void {
    const { data, rate, random } = this;
    for (const [hz, ms, loud] of modes)
      for (const half of [-1, 1]) {
        const w = (2 * Math.PI * hz * (1 + half * spread * (0.4 + random() * 0.6))) / rate;
        const fall = Math.exp(-1000 / (ms * rate));
        let g = gain * loud * (0.42 + random() * 0.16);
        const from = Math.round(at * rate);
        const phase = half < 0 ? 0 : random() * 0.5;
        for (let i = from, n = 0; i < data.length && g > 1e-5; i++, n++, g *= fall) data[i] += g * Math.sin(w * n + phase * Math.min(1, n / 20));
      }
  }

  /** Noise between two frequencies that rises and falls. */
  hiss(at: number, rise: number, ms: number, low: number, high: number, gain: number, grain = 0): void {
    const { data, rate, random } = this;
    const from = Math.round(at * rate);
    const up = Math.max(1, rise * rate);
    const fall = Math.exp(-1000 / (ms * rate));
    const [a, b] = [1 - Math.exp((-2 * Math.PI * high) / rate), 1 - Math.exp((-2 * Math.PI * low) / rate)];
    // Narrow bands lose most of the noise, this brings them back to the same loudness.
    const level = gain / Math.sqrt(Math.max(0.02, (high - low) / (rate / 2)));
    let [l1, l2, h, g, coarse] = [0, 0, 0, 1, 1];
    for (let i = from, n = 0; i < data.length && g > 1e-4; i++, n++) {
      if (n > up) g *= fall;
      if (grain && n % Math.round(rate / grain) === 0) coarse = random() ** 3 * 2.4;
      l1 += a * (random() * 2 - 1 - l1);
      l2 += a * (l1 - l2);
      h += b * (l2 - h);
      data[i] += (l2 - h) * level * g * Math.min(1, n / up) * coarse;
    }
  }

  /** The knock itself: a push shorter than a thousandth of a second. */
  knock(at: number, ms: number, gain: number): void {
    const n = Math.max(2, Math.round((ms / 1000) * this.rate));
    const from = Math.round(at * this.rate);
    for (let i = 0; i < n * 2 && from + i < this.data.length; i++) this.data[from + i] += gain * Math.sin((Math.PI * i) / n) * (i < n ? 1 : 0.45);
  }

  /** A tone that slides, for bubbles. */
  slide(at: number, ms: number, f0: number, f1: number, gain: number): void {
    const { data, rate } = this;
    const from = Math.round(at * rate);
    const n = Math.round((ms / 1000) * rate * 4);
    let phase = 0;
    for (let i = 0; i < n && from + i < data.length; i++) {
      const s = i / n;
      phase += (2 * Math.PI * (f0 + (f1 - f0) * s)) / rate;
      data[from + i] += gain * Math.sin(phase) * Math.min(1, i / 60) * Math.exp(-4 * s);
    }
  }

  /** The stroke comes back from the trees, dull and very quiet. */
  echo(taps: [seconds: number, gain: number][]): void {
    const dry = this.data.slice();
    const k = 1 - Math.exp((-2 * Math.PI * 1500) / this.rate);
    for (const [s, g] of taps) {
      const d = Math.round(s * this.rate);
      let low = 0;
      for (let i = d; i < this.data.length; i++) this.data[i] += (low += k * (dry[i - d] - low)) * g;
    }
  }

  /** Brings the loudest sample to the same level everywhere. `drive` squeezes the peak, that makes a knock denser. */
  done(drive = 1): Float32Array<ArrayBuffer> {
    const { data, rate } = this;
    let top = 1e-9;
    for (const v of data) top = Math.max(top, Math.abs(v));
    const end = Math.min(data.length, Math.round(0.01 * rate));
    const full = Math.tanh(drive);
    for (let i = 0; i < data.length; i++) data[i] = (Math.tanh((data[i] / top) * drive) / full) * 0.9 * Math.min(1, (data.length - i) / end);
    return data;
  }

  /** Makes the end run into the beginning and brings it to the same level as everything else. */
  loop(seconds: number): Float32Array<ArrayBuffer> {
    const n = Math.round(seconds * this.rate);
    const keep = this.data.length - n;
    for (let i = 0; i < n; i++) {
      const s = i / n;
      this.data[i] = this.data[i] * Math.sqrt(s) + this.data[keep + i] * Math.sqrt(1 - s);
    }
    const out = this.data.slice(0, keep);
    let top = 1e-9;
    for (const v of out) top = Math.max(top, Math.abs(v));
    return out.map((v) => (v / top) * 0.9);
  }
}

/** Tones of the plastic cup: the first is the air inside, the rest its wall. */
const CUP: Mode[] = [[640, 24, 1], [1180, 17, 0.8], [1930, 13, 0.7], [2870, 9, 0.5], [4350, 6, 0.3]];
const shift = (modes: Mode[], f: number, ms = 1): Mode[] => modes.map(([hz, t, g]) => [hz * f, t * ms, g]);
/** A horn: many overtones that die away one after another. */
const horn = (hz: number, ms: number): Mode[] => [1, 2, 3, 4, 5, 6].map((k): Mode => [hz * k, ms / (0.7 + k * 0.3), [1, 0.8, 0.62, 0.36, 0.2, 0.1][k - 1]]);
const bar = (hz: number): Mode[] => [[hz, 190, 1], [hz * 3.98, 48, 0.24], [hz * 9.2, 14, 0.09]];

const RECIPES: Record<SoundName, (tape: (seconds: number) => Tape, random: () => number) => Float32Array<ArrayBuffer>> = {
  swing(tape) {
    const t = tape(0.5);
    t.hiss(0.02, 0.17, 55, 350, 1500, 0.8);
    t.hiss(0.08, 0.11, 30, 1200, 4200, 0.35);
    return t.done();
  },
  /** A thin titanium shell: a hard crack that rings high and briefly. */
  driver(tape) {
    const t = tape(0.5);
    t.knock(0, 0.24, 1.5);
    t.hiss(0, 0.0002, 2.6, 1800, 13000, 1.5);
    t.ring([[760, 9, 0.5], [1420, 10, 0.42], [2950, 24, 0.62], [3680, 31, 0.8], [4420, 27, 0.56], [5610, 19, 0.4], [7240, 12, 0.26], [9100, 7, 0.16]]);
    t.ring([[165, 22, 0.55]], 0.0006);
    t.hiss(0.004, 0.01, 34, 900, 5200, 0.05);
    t.echo([[0.071, 0.05], [0.118, 0.035], [0.19, 0.022]]);
    return t.done(1.7);
  },
  /** A solid blade: a dry click, then the thud of the sole and the torn grass. */
  iron(tape) {
    const t = tape(0.42);
    t.knock(0, 0.34, 1.5);
    t.hiss(0, 0.0002, 1.9, 1200, 9500, 1.25);
    t.ring([[980, 7, 0.55], [2140, 10, 0.75], [3870, 11, 0.6], [5920, 8, 0.36], [8300, 5, 0.18]]);
    t.ring([[118, 22, 0.42], [196, 15, 0.3]], 0.0022);
    t.hiss(0.003, 0.006, 26, 260, 2600, 0.42, 900);
    t.hiss(0.02, 0.02, 46, 1500, 6500, 0.06, 500);
    t.echo([[0.071, 0.04], [0.124, 0.025]]);
    return t.done(1.6);
  },
  /** Slides under the ball, more grass than click. */
  wedge(tape) {
    const t = tape(0.42);
    t.knock(0, 0.42, 1.1);
    t.hiss(0, 0.0003, 1.8, 1000, 7500, 0.8);
    t.ring([[860, 6, 0.5], [1830, 8, 0.6], [3350, 8, 0.42], [5200, 6, 0.2]]);
    t.ring([[106, 24, 0.46], [178, 16, 0.32]], 0.002);
    t.hiss(0.001, 0.008, 44, 350, 3800, 0.55, 700);
    t.hiss(0.03, 0.03, 50, 1800, 7000, 0.09, 420);
    return t.done(1.5);
  },
  /** Slow and soft: a small round tock without any grass. */
  putter(tape) {
    const t = tape(0.2);
    t.knock(0, 0.46, 0.9);
    t.hiss(0, 0.0003, 1.2, 900, 5200, 0.35);
    t.ring([[720, 7, 0.45], [1560, 13, 0.8], [2690, 11, 0.55], [4210, 7, 0.26]], 0, 1, 0.008);
    t.ring([[240, 14, 0.4]], 0.0005);
    return t.done(1.2);
  },
  /** Out of the bunker: the club never touches the ball. */
  sand(tape) {
    const t = tape(0.6);
    t.ring([[96, 26, 0.5], [158, 18, 0.34]]);
    t.hiss(0, 0.004, 46, 300, 3600, 1.0, 1300);
    t.hiss(0.05, 0.05, 90, 1800, 8000, 0.2, 260);
    return t.done(1.5);
  },
  /** What a club tears along on its way through long grass. Goes on top of the stroke itself. */
  grassCut(tape, random) {
    const t = tape(0.42);
    t.hiss(0, 0.012, 52, 900, 5200, 0.5, 900);
    for (let i = 0; i < 16; i++) t.hiss(random() ** 1.4 * 0.24, 0.002, 4 + random() * 9, 1500 + random() * 1500, 5200 + random() * 3000, 0.34 * (1 - i / 22));
    return t.done(1.2);
  },
  /** The sole of the club over something hard. */
  scrape(tape, random) {
    const t = tape(0.3);
    t.ring([[1640, 16, 0.4], [2870, 22, 0.5], [4630, 14, 0.3]], 0, 0.5);
    t.hiss(0, 0.004, 40, 1300, 7000, 0.8, 1700);
    for (let i = 0; i < 9; i++) t.hiss(random() * 0.12, 0.0005, 3, 2000, 9000, 0.4 * random());
    return t.done(1.3);
  },
  /** Ball against the edge of the liner, half turf and half plastic. */
  rim(tape) {
    const t = tape(0.2);
    t.knock(0, 0.5, 0.7);
    t.ring(shift(CUP, 1.32, 0.55));
    t.ring([[230, 12, 0.5]]);
    t.hiss(0, 0.001, 5, 900, 6000, 0.4);
    return t.done(1.2);
  },
  /** Ball against the wall inside. */
  rattle(tape) {
    const t = tape(0.2);
    t.knock(0, 0.4, 0.7);
    t.ring(shift(CUP, 1.12, 0.85));
    t.hiss(0, 0.0004, 1.6, 1500, 7000, 0.35);
    return t.done(1.2);
  },
  /** Ball on the floor of the cup: the whole of it answers. */
  bottom(tape) {
    const t = tape(0.32);
    t.knock(0, 0.5, 0.8);
    t.ring(shift(CUP, 0.93, 1.5));
    t.ring([[312, 34, 0.62], [186, 24, 0.25]]);
    t.hiss(0, 0.0005, 2.2, 1200, 6500, 0.55);
    return t.done(1.35);
  },
  /** Thin fibreglass pole: a sharp high tink that is over at once. It is far too slender to boom. */
  pole(tape) {
    const t = tape(0.15);
    t.knock(0, 0.12, 0.8);
    t.hiss(0, 0.0001, 1.1, 3000, 14000, 0.8);
    t.ring([[1480, 4, 0.22], [2730, 9, 0.5], [4190, 12, 0.72], [6050, 9, 0.5], [8420, 6, 0.3], [11300, 3.5, 0.16]], 0, 1, 0.005);
    return t.done(1.3);
  },
  /** The same pole at its foot, where the cup holds it tight: a dull klonk without the bright tones. */
  poleFoot(tape) {
    const t = tape(0.15);
    t.knock(0, 0.4, 0.8);
    t.hiss(0, 0.0003, 1.6, 700, 3600, 0.4);
    t.ring([[590, 8, 0.4], [1020, 11, 0.7], [1710, 9, 0.5], [2640, 6, 0.24]], 0, 1, 0.006);
    return t.done(1.2);
  },
  /** The cloth of the flag after a knock on its pole: a few soft flaps, each weaker than the one before. */
  flap(tape, random) {
    const t = tape(0.55);
    for (let i = 0, at = 0.02; i < 6; i++, at += 0.066 + random() * 0.022) {
      const loud = 0.62 ** i * (0.8 + random() * 0.4);
      t.hiss(at, 0.014, 15, 260, 1500, 0.6 * loud);
      t.hiss(at + 0.006, 0.008, 9, 1500, 4200, 0.16 * loud, 900);
    }
    return t.done();
  },
  turf(tape) {
    const t = tape(0.25);
    t.ring([[92, 24, 0.7], [148, 18, 0.6], [262, 11, 0.5], [510, 6, 0.2]]);
    t.hiss(0, 0.002, 12, 220, 1900, 0.5);
    t.hiss(0.004, 0.006, 26, 1400, 5600, 0.06, 700);
    return t.done(1.3);
  },
  /** Close-cut and firm but soft on top: a short dull pat, no grass to be heard. */
  green(tape) {
    const t = tape(0.18);
    t.ring([[118, 17, 0.7], [205, 11, 0.6], [390, 6, 0.3]]);
    t.hiss(0, 0.0015, 7, 200, 1500, 0.34);
    return t.done(1.2);
  },
  /** Long grass gives way before the ground does. */
  rough(tape, random) {
    const t = tape(0.36);
    t.ring([[86, 20, 0.34], [140, 14, 0.24]], 0.012);
    t.hiss(0, 0.007, 34, 700, 4200, 0.6, 1100);
    for (let i = 0; i < 14; i++) t.hiss(0.004 + random() ** 1.5 * 0.2, 0.002, 4 + random() * 9, 1300 + random() * 1400, 4600 + random() * 2600, 0.3 * (1 - i / 20));
    return t.done(1.1);
  },
  bunker(tape) {
    const t = tape(0.35);
    t.ring([[104, 18, 0.45]]);
    t.hiss(0, 0.002, 30, 300, 3000, 0.9, 1500);
    t.hiss(0.02, 0.02, 55, 1800, 7000, 0.14, 380);
    return t.done(1.3);
  },
  path(tape) {
    const t = tape(0.2);
    t.knock(0, 0.3, 1.2);
    t.hiss(0, 0.0002, 2, 1400, 9000, 0.8);
    t.ring([[1240, 9, 0.5], [2760, 11, 0.7], [4080, 7, 0.4], [330, 12, 0.5]]);
    return t.done(1.4);
  },
  /** A hard knock among small stones that fly apart and rattle back down. */
  gravel(tape, random) {
    const t = tape(0.4);
    t.knock(0, 0.3, 1);
    t.hiss(0, 0.0004, 6, 1200, 8000, 0.8);
    t.ring([[1050, 7, 0.4], [2300, 8, 0.5]]);
    for (let i = 0; i < 22; i++) {
      const f = 1800 + random() * 3200;
      t.ring([[f, 2 + random() * 3, 1], [f * 1.7, 2, 0.4]], 0.012 + random() ** 1.6 * 0.26, 0.3 * (1 - i / 30) * (0.4 + random()));
    }
    return t.done(1.3);
  },
  /** Trodden earth: firmer than turf, duller than stone. */
  dirt(tape) {
    const t = tape(0.22);
    t.knock(0, 0.7, 0.6);
    t.ring([[135, 18, 0.7], [260, 13, 0.6], [560, 7, 0.4], [980, 4, 0.2]]);
    t.hiss(0, 0.0008, 7, 500, 3600, 0.4, 1400);
    return t.done(1.3);
  },
  /** The deck of a bridge: planks over nothing, so they boom for a moment. */
  plank(tape) {
    const t = tape(0.36);
    t.knock(0, 0.5, 1);
    t.ring([[196, 48, 0.8], [318, 36, 0.7], [545, 22, 0.55], [905, 12, 0.4], [1610, 6, 0.24]], 0, 1, 0.02);
    t.hiss(0, 0.0004, 3, 900, 5200, 0.5);
    return t.done(1.3);
  },
  /** Rock and masonry do not give at all. */
  stone(tape) {
    const t = tape(0.18);
    t.knock(0, 0.22, 1.3);
    t.hiss(0, 0.0002, 2.4, 1600, 10000, 0.8);
    t.ring([[1720, 7, 0.6], [2980, 6, 0.6], [4700, 4, 0.36], [420, 10, 0.4]]);
    return t.done(1.5);
  },
  /** A tree trunk: solid wood under bark. */
  trunk(tape) {
    const t = tape(0.26);
    t.knock(0, 0.55, 1);
    t.ring([[230, 24, 0.7], [410, 19, 0.75], [760, 11, 0.5], [1340, 6, 0.26]], 0, 1, 0.015);
    t.hiss(0, 0.0006, 4, 700, 4200, 0.45);
    return t.done(1.35);
  },
  leaves(tape, random) {
    const t = tape(0.7);
    t.ring([[190, 14, 0.7], [430, 9, 0.5]]);
    t.hiss(0, 0.001, 8, 500, 4000, 0.6);
    for (let i = 0; i < 26; i++) t.hiss(0.01 + random() ** 1.6 * 0.5, 0.002, 5 + random() * 14, 1600 + random() * 1600, 5000 + random() * 5000, 0.34 * (1 - i / 34));
    return t.done(1.2);
  },
  splash(tape, random) {
    const t = tape(1.0);
    t.ring([[120, 26, 0.8]]);
    t.hiss(0, 0.003, 34, 300, 4200, 1.0);
    t.slide(0.028, 34, 330, 760, 0.8);
    t.hiss(0.06, 0.05, 130, 1200, 7500, 0.34, 170);
    for (let i = 0; i < 9; i++) {
      const f = 600 + random() * 1500;
      t.slide(0.12 + random() * 0.6, 8 + random() * 14, f, f * (1.4 + random() * 0.6), 0.2 * random() + 0.05);
    }
    return t.done(1.2);
  },
  /** A ball that burns: a dull thump into something thick, then it hisses and crackles until nothing is left. */
  lava(tape, random) {
    const t = tape(1.5);
    t.ring([[74, 60, 0.9], [118, 34, 0.5]]);
    t.slide(0.03, 90, 150, 62, 0.5);
    t.hiss(0.05, 0.09, 420, 1900, 8200, 0.34, 220);
    t.hiss(0.02, 0.02, 120, 260, 1300, 0.4);
    for (let i = 0; i < 22; i++) t.hiss(0.12 + random() ** 1.5 * 1.1, 0.001, 3 + random() * 7, 1500 + random() * 1500, 5200 + random() * 3500, 0.3 * (1 - i / 30));
    return t.done(1.1);
  },
  /** A ball falls into the clouds: nothing but a breath of air that closes behind it. */
  cloud(tape) {
    const t = tape(1.4);
    t.hiss(0, 0.16, 300, 180, 900, 0.5);
    t.hiss(0.05, 0.3, 260, 900, 3200, 0.16);
    return t.done(0.7);
  },
  /** A firm cloud throws it up again: a soft, round thump that swings upwards. */
  spring(tape) {
    const t = tape(0.9);
    t.slide(0, 130, 110, 250, 0.9);
    t.slide(0.02, 90, 220, 500, 0.35);
    t.hiss(0, 0.02, 70, 200, 1100, 0.3);
    return t.done(1);
  },
  /** A few centimetres of water on the ground: a slap and some drops. */
  puddle(tape, random) {
    const t = tape(0.5);
    t.hiss(0, 0.002, 22, 500, 5200, 0.9);
    t.slide(0.02, 16, 520, 1050, 0.5);
    for (let i = 0; i < 7; i++) {
      const f = 900 + random() * 1700;
      t.slide(0.05 + random() * 0.3, 5 + random() * 8, f, f * (1.4 + random() * 0.5), 0.05 + 0.2 * random());
    }
    return t.done(1.2);
  },
  /** A ball that runs through short grass: hardly more than breath, with the touch of single blades in it. */
  rollGrass(tape, random) {
    const t = tape(2.6);
    t.hiss(0, 0.001, 1e7, 160, 700, 0.1);
    for (let i = 0; i < 420; i++) t.hiss(random() * 2.5, 0.004, 5 + random() * 9, 700 + random() * 900, 2600 + random() * 1800, 0.1 + 0.24 * random() ** 2);
    return t.loop(0.4);
  },
  /** Over asphalt, concrete or ice: an even hum of the dimples and the grain of the ground. */
  rollHard(tape, random) {
    const t = tape(2.6);
    t.hiss(0, 0.001, 1e7, 380, 1500, 0.4);
    for (let i = 0; i < 90; i++) t.ring([[1100 + random() * 700, 3, 1], [2500 + random() * 900, 2, 0.4]], random() * 2.5, 0.05 + 0.18 * random() ** 2);
    return t.loop(0.4);
  },
  /** From one small stone to the next. */
  rollGravel(tape, random) {
    const t = tape(2.6);
    t.hiss(0, 0.001, 1e7, 300, 1300, 0.1);
    for (let i = 0; i < 260; i++) {
      const f = 1300 + random() * 2600;
      t.ring([[f, 2 + random() * 3, 1], [f * 1.6, 2, 0.4]], random() * 2.5, 0.08 + 0.42 * random() ** 2);
    }
    return t.loop(0.4);
  },
  /** Along a deck, with a knock at every gap between the planks. */
  rollWood(tape, random) {
    const t = tape(2.6);
    t.hiss(0, 0.001, 1e7, 150, 620, 0.36);
    for (let at = 0.02; at < 2.5; at += 0.1 + random() * 0.03) t.ring([[205, 22, 0.8], [390, 15, 0.6], [820, 7, 0.3]], at, 0.3 + 0.14 * random(), 0.02);
    return t.loop(0.4);
  },
  /** Rubber soles on something hard. */
  stepPath(tape) {
    const t = tape(0.2);
    t.knock(0, 0.9, 0.5);
    t.ring([[160, 14, 0.6], [340, 9, 0.4]]);
    t.hiss(0, 0.002, 9, 500, 3800, 0.4);
    t.hiss(0.06, 0.012, 14, 900, 4200, 0.16);
    return t.done();
  },
  stepGravel(tape, random) {
    const t = tape(0.32);
    t.hiss(0, 0.01, 30, 700, 5200, 0.5, 1500);
    for (let i = 0; i < 24; i++) t.ring([[1600 + random() * 3000, 2 + random() * 2, 1]], random() * 0.2, 0.2 * random());
    return t.done();
  },
  stepSand(tape) {
    const t = tape(0.32);
    t.hiss(0, 0.02, 40, 300, 2600, 0.6, 1300);
    t.hiss(0.08, 0.03, 40, 900, 5000, 0.2, 700);
    return t.done();
  },
  stepWood(tape) {
    const t = tape(0.3);
    t.knock(0, 1.2, 0.6);
    t.ring([[128, 40, 0.8], [226, 28, 0.6], [470, 14, 0.36], [890, 7, 0.16]], 0, 1, 0.02);
    return t.done();
  },
  /** Soaked grass: it squelches and lets go again. */
  stepWet(tape, random) {
    const t = tape(0.34);
    t.hiss(0, 0.012, 26, 350, 3200, 0.6, 700);
    for (let i = 0; i < 5; i++) t.slide(0.02 + random() * 0.18, 7 + random() * 8, 420 + random() * 500, 800 + random() * 900, 0.16);
    return t.done();
  },
  /** Snow is pressed together, that creaks. */
  stepSnow(tape, random) {
    const t = tape(0.34);
    t.hiss(0, 0.04, 40, 500, 3200, 0.4, 900);
    for (let at = 0.01; at < 0.2; at += 0.006 + random() * 0.006) t.hiss(at, 0.0006, 3, 1100, 3600, 0.4 * Math.sin((Math.PI * at) / 0.21));
    return t.done();
  },
  step(tape) {
    const t = tape(0.25);
    t.ring([[98, 14, 0.3]]);
    t.hiss(0, 0.012, 24, 260, 2200, 0.6, 800);
    t.hiss(0.05, 0.02, 26, 900, 5200, 0.22, 420);
    return t.done();
  },
  /** The switch between battery and motor closes: a dry clack that bounces once. */
  relay(tape, random) {
    const t = tape(0.12);
    const clack: Mode[] = [[340, 8, 0.45], [980, 6, 0.7], [2150, 4, 0.4], [3900, 2.5, 0.16]];
    t.knock(0, 0.5, 0.6);
    t.ring(clack);
    t.ring(clack, 0.011 + random() * 0.004, 0.34);
    return t.done(1.2);
  },
  /** Somebody sits down on a seat of foam and vinyl: it sticks and slips, first faster and then slower. */
  creak(tape, random) {
    const t = tape(0.6);
    t.ring([[84, 30, 0.5], [130, 22, 0.3]], 0.02);
    t.hiss(0.02, 0.05, 70, 180, 900, 0.16);
    const pitch = 0.92 + random() * 0.16;
    for (let at = 0.05; at < 0.42; ) {
      const s = (at - 0.05) / 0.37;
      t.ring([[430 * pitch, 9, 0.6], [690 * pitch, 7, 0.8], [1180 * pitch, 4, 0.35]], at, 0.34 * Math.sin(Math.PI * s) ** 1.4 * (0.7 + random() * 0.6));
      at += (1 / (58 + 62 * Math.sin(Math.PI * s))) * (0.9 + random() * 0.2);
    }
    return t.done(1.1);
  },
  /** Blades of grass that brush along the tyres, one soft stroke after another. */
  tyreGrass(tape, random) {
    const t = tape(3.4);
    for (let i = 0; i < 230; i++) t.hiss(random() * 3.2, 0.012 + random() * 0.012, 14 + random() * 22, 420 + random() * 500, 1500 + random() * 1300, 0.12 + 0.3 * random() ** 2);
    return t.loop(0.4);
  },
  /** Tyres on a fine hard path: a low even roll and now and then a grain of sand. */
  tyrePath(tape, random) {
    const t = tape(3.4);
    t.hiss(0, 0.001, 1e7, 110, 420, 0.4);
    for (let i = 0; i < 120; i++) t.hiss(random() * 3.3, 0.0015, 2 + random() * 4, 900, 2600, 0.1 + 0.26 * random() ** 3);
    return t.loop(0.4);
  },
  /** Tyres over loose stones that crunch and jump aside. */
  tyreGravel(tape, random) {
    const t = tape(3.4);
    t.hiss(0, 0.001, 1e7, 200, 1100, 0.16);
    for (let i = 0; i < 520; i++) t.hiss(random() * 3.3, 0.001, 2 + random() * 5, 900 + random() * 900, 3200 + random() * 2600, 0.1 + 0.4 * random() ** 2);
    return t.loop(0.4);
  },
  /** Tyres over the planks of a bridge: one dull knock after the other above a hollow roll. */
  tyreWood(tape, random) {
    const t = tape(3.4);
    t.hiss(0, 0.001, 1e7, 80, 300, 0.4);
    for (let at = 0.03; at < 3.2; at += 0.13 + random() * 0.03) t.ring([[92, 40, 0.9], [168, 30, 0.7], [330, 14, 0.36], [610, 7, 0.16]], at, 0.4 + 0.2 * random(), 0.03);
    return t.loop(0.4);
  },
  /** A club leaves the bag: it slides along the others. */
  bagOut(tape, random) {
    const t = tape(0.6);
    t.hiss(0.02, 0.12, 90, 500, 3200, 0.3, 500);
    for (let i = 0; i < 4; i++) t.ring([[1900 + random() * 900, 26, 0.6], [3700 + random() * 1200, 18, 0.4]], 0.08 + random() * 0.28, 0.3 + 0.4 * random(), 0.006);
    return t.done();
  },
  /** And back: it slides down and knocks on the bottom. */
  bagIn(tape, random) {
    const t = tape(0.6);
    t.hiss(0.01, 0.1, 50, 400, 2600, 0.24, 500);
    t.ring([[150, 26, 0.8], [290, 18, 0.5]], 0.2);
    for (let i = 0; i < 3; i++) t.ring([[2100 + random() * 900, 24, 0.6], [4200 + random() * 900, 16, 0.4]], 0.18 + random() * 0.12, 0.4 + 0.3 * random(), 0.006);
    return t.done();
  },
  /** Knitted cloth that is pulled along a club head. */
  cover(tape) {
    const t = tape(0.4);
    t.hiss(0.01, 0.12, 50, 400, 3000, 0.5, 260);
    t.hiss(0.2, 0.02, 18, 300, 1600, 0.5);
    return t.done();
  },
  /** A few whistled notes. */
  bird(tape, random) {
    const t = tape(1.6);
    const f = 2700 + random() * 1200;
    for (let k = 0, at = 0.03; k < 4 + random() * 4; k++, at += 0.12 + random() * 0.07) t.slide(at, 22, f * (1 + random() * 0.2), f * (0.8 + random() * 0.4), 0.4 + random() * 0.6);
    return t.done();
  },
  /** The long soft call of a tawny owl, far away. */
  owl(tape, random) {
    const t = tape(2.4);
    const f = 760 + random() * 90;
    t.slide(0.03, 150, f, f * 0.93, 0.8);
    for (let k = 0; k < 7; k++) t.slide(0.95 + k * 0.075, 26, f * 0.96, f, 0.3 + 0.04 * k);
    t.slide(1.5, 190, f * 1.02, f * 0.9, 0.9);
    return t.done();
  },
  /** Two or three chirps, each of them a few pulses of one high tone. */
  cricket(tape, random) {
    const t = tape(1.7);
    const f = 4300 + random() * 500;
    for (let k = 0, at = 0.02; k < 3; k++, at += 0.5 + random() * 0.05) for (let i = 0; i < 4; i++) t.slide(at + i * 0.033, 7, f, f * 0.99, 0.5 + 0.15 * i);
    return t.done();
  },
  /** Quack: a buzz through a nose, the first one the loudest. */
  duck(tape, random) {
    const t = tape(1.2);
    const f = 215 + random() * 40;
    for (let k = 0, at = 0.02; k < 2 + random() * 2; k++, at += 0.26) t.ring([3, 4, 5, 6, 7, 9].map((n): Mode => [f * n * (1 - 0.03 * k), 60, [0.5, 0.9, 1, 0.7, 0.4, 0.2][[3, 4, 5, 6, 7, 9].indexOf(n)]]), at, 0.8 ** k, 0.004);
    return t.done(1.6);
  },
  /** Drops on leaves, thicker and closer than on grass. */
  rainLeaves(tape, random) {
    const t = tape(8);
    t.hiss(0, 0.4, 1e7, 500, 2600, 0.05);
    for (let i = 0; i < 1500; i++) t.hiss(random() * 7.9, 0.0008, 2 + random() * 5, 900 + random() * 900, 3200 + random() * 2600, 0.04 + 0.4 * random() ** 4);
    return t.loop(1);
  },
  /** Drops on a roof: each of them a small dull knock. */
  rainRoof(tape, random) {
    const t = tape(8);
    t.hiss(0, 0.4, 1e7, 250, 1200, 0.05);
    for (let i = 0; i < 900; i++) t.ring([[360 + random() * 500, 7, 1], [1100 + random() * 900, 4, 0.5]], random() * 7.9, 0.04 + 0.42 * random() ** 4, 0.02);
    return t.loop(1);
  },
  /** Running water is nothing but bubbles. */
  brook(tape, random) {
    const t = tape(8);
    t.hiss(0, 0.4, 1e7, 300, 1500, 0.05);
    for (let i = 0; i < 900; i++) {
      const f = 380 + random() ** 1.6 * 1700;
      t.slide(random() * 7.8, 6 + random() * 16, f, f * (1.15 + random() * 0.5), 0.03 + 0.2 * random() ** 2);
    }
    return t.loop(1);
  },
  /** Low waves that run up a beach and back. */
  waves(tape) {
    const t = tape(13);
    t.hiss(0, 0.6, 1e7, 120, 700, 0.12);
    [0.2, 4.1, 8.2].forEach((at, i) => t.hiss(at, 1.5 + 0.3 * i, 900, 250, 2600, 0.4 + 0.1 * i));
    return t.loop(1);
  },
  /** Air in the crowns of the trees. The game lets only single gusts of it through. */
  wind(tape) {
    const t = tape(8);
    t.hiss(0, 0.4, 1e7, 90, 380, 0.5);
    return t.loop(1);
  },
  /** Soft rain: drops that fall on leaves and grass, near and far, over a hush so low that it never turns into a hiss. */
  rain(tape, random) {
    const t = tape(12);
    t.hiss(0, 0.4, 1e7, 180, 900, 0.035);
    for (let i = 0; i < 1500; i++) {
      const near = random() ** 4;
      const f = 520 + random() * 1500;
      t.ring([[f, 3 + random() * 5, 1], [f * 1.9, 2, 0.25]], random() * 11.9, 0.05 + 0.42 * near, 0.02);
    }
    return t.loop(1);
  },
  tick(tape) {
    const t = tape(0.08);
    t.knock(0, 0.3, 0.5);
    t.ring([[1480, 7, 0.8], [2900, 4, 0.3]]);
    return t.done();
  },
  good(tape) {
    const t = tape(1.5);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => t.ring(bar(f), i * 0.1, 0.7 + i * 0.1, 0.001));
    return t.done();
  },
  /** Two quiet notes, higher than those for the result that has just been heard. */
  award(tape) {
    const t = tape(1.3);
    [1046.5, 1567.98].forEach((f, i) => t.ring(bar(f), i * 0.13, 0.6 + i * 0.2, 0.001));
    return t.done();
  },
  poor(tape) {
    const t = tape(1.0);
    [392, 329.63].forEach((f, i) => t.ring(bar(f), i * 0.17, 1, 0.001));
    return t.done();
  },
  /** Ta-ta-ta-taa: three short notes and a long chord on top. */
  triumph(tape) {
    const t = tape(3.2);
    [0, 0.16, 0.32].forEach((at) => t.ring(horn(392, 90), at, 0.7, 0.003));
    [523.25, 659.25, 783.99].forEach((f) => t.ring(horn(f, 620), 0.5, 0.55, 0.003));
    [523.25, 783.99, 1046.5].forEach((f) => t.ring(bar(f), 0.5, 0.3, 0.001));
    [587.33, 698.46, 880].forEach((f) => t.ring(horn(f, 160), 1.06, 0.36, 0.003));
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => t.ring(horn(f, 900), 1.32, 0.5, 0.003));
    return t.done(1.3);
  },
  /** A small crowd: every clap is a short puff of air between two palms. */
  applause(tape, random) {
    const t = tape(3.4);
    for (let i = 0; i < 230; i++) {
      const at = 0.05 + random() * 3.1;
      const loud = Math.min(1, at / 0.5) * Math.min(1, (3.3 - at) / 1.5) * (0.25 + 0.75 * random());
      const tone = 700 + random() * 900;
      t.hiss(at, 0.0008, 5 + random() * 6, tone * 0.6, tone * 2.6, 0.5 * loud);
    }
    return t.done(1.6);
  },
};

export const SOUNDS = Object.keys(RECIPES) as SoundName[];
/** Sounds without an end. There is one version of each. */
export const LOOPS: SoundName[] = [
  "rollGrass", "rollHard", "rollGravel", "rollWood", "tyreGrass", "tyrePath", "tyreGravel", "tyreWood",
  "wind", "rain", "rainLeaves", "rainRoof", "brook", "waves",
];

/** The samples of one effect. Another take gives the same thing hit a little differently. */
export function synth(name: SoundName, rate: number, take = 0): Float32Array<ArrayBuffer> {
  const random = rng(name.length * 7919 + name.charCodeAt(0) * 131 + take * 977 + 5);
  return RECIPES[name]((seconds) => new Tape(seconds, rate, random), random);
}
