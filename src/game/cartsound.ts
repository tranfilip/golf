/**
 * The golf cart is electric. Its motor is a clear quiet tone that climbs with the speed, under it the tyres brush
 * through the grass, roll along the path, crunch over gravel or knock from plank to plank. A relay clicks when it sets off and when it stops.
 */
import { take } from "./bank";
import type { Footing } from "./footing";
import { clamp } from "./geom";
import { mixer, type Mixer } from "./mixer";
import { Glide, Loop } from "./voices";

/** Hz of the motor at walking pace and how many more each m/s adds. */
const TONE = [105, 25] as const;
/** The tones of the motor: how many times higher, how loud. The highest one are the gears. No two lie close together, that would rumble like an engine. */
const PARTS: [type: OscillatorType, times: number, gain: number][] = [["sine", 1, 0.62], ["triangle", 2, 0.3], ["sine", 5.02, 0.035]];
const HUM = 0.034;
const TYRES = { tyreGrass: 0.085, tyrePath: 0.065, tyreGravel: 0.13, tyreWood: 0.065 } as const;
type Tyre = keyof typeof TYRES;
const TYRE_NAMES = Object.keys(TYRES) as Tyre[];
/** What the tyres sound like on whatever is under them. */
export const tyreOn = (on: Footing): Tyre => (on === "gravel" ? "tyreGravel" : on === "wood" ? "tyreWood" : on === "hard" || on === "dirt" || on === "ice" ? "tyrePath" : "tyreGrass");
/** Slower than this, in m/s, counts as standing. */
const STILL = 0.15;
/** Fastest the cart drives. */
const TOP = 10.5;

/** What the motor does at a speed: its pitch in Hz and how loud it is, from 0 to 1. */
export function motorAt(speed: number, out = { hz: 0, loud: 0 }): { hz: number; loud: number } {
  const v = clamp(Math.abs(speed), 0, TOP);
  out.hz = TONE[0] + TONE[1] * v;
  out.loud = v < STILL ? 0 : 0.35 + 0.65 * (v / TOP);
  return out;
}
const now = motorAt(0);

/** Motor and tyres. They are built for the first ride and stay for all others. Null while one of the sounds is not there yet. */
function build({ ctx, effects }: Mixer) {
  const sounds = TYRE_NAMES.map((name) => take(name));
  if (sounds.includes(null)) return null;
  const loop = new Loop(ctx, effects, 0.09);
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.Q.value = 0.4;
  const hum = ctx.createGain();
  soft.connect(hum).connect(loop.input);
  const tones = PARTS.map(([type, times, gain]) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(soft);
    osc.start();
    return { pitch: new Glide(osc.frequency, 0.09), times };
  });
  const tyres = TYRE_NAMES.map((name, i) => {
    const src = ctx.createBufferSource();
    src.buffer = sounds[i];
    src.loop = true;
    const g = ctx.createGain();
    src.connect(g).connect(loop.input);
    src.start();
    return { name, loud: new Glide(g.gain, 0.14), rate: new Glide(src.playbackRate, 0.14) };
  });
  const [bright, loudness] = [new Glide(soft.frequency, 0.09), new Glide(hum.gain, 0.1)];
  return {
    start() {
      if (!loop.start()) return;
      loudness.set(0);
      bright.set(500);
      for (const { pitch, times } of tones) pitch.set(TONE[0] * times);
      for (const { loud } of tyres) loud.set(0);
    },
    /** Everything glides, so neither the pitch nor the change from one ground to the next ever jumps. */
    drive(speed: number, on: Footing) {
      const t = ctx.currentTime;
      const { hz: even, loud } = motorAt(speed, now);
      // The ground is never quite flat. Without this the motor would sound like a test tone.
      const hz = even * (1 + 0.006 * Math.sin(t * 4.3) + 0.004 * Math.sin(t * 11.7));
      for (const { pitch, times } of tones) pitch.to(hz * times, t);
      bright.to(420 + hz * 2.2, t);
      loudness.to(HUM * loud, t);
      const v = clamp(speed / TOP, 0, 1);
      const under = tyreOn(on);
      for (const { name, loud, rate } of tyres) {
        loud.to(name === under ? TYRES[name] * v : 0, t);
        if (name === under) rate.to(0.7 + 0.5 * v, t);
      }
    },
    stop: () => loop.stop(),
  };
}

let cart: ReturnType<typeof build> | null = null;
let running = false;

/**
 * Called every frame.
 * @param aboard whether somebody is still at the cart. If not, the film was cut and nobody hears it stop.
 * @param click  plays the relay
 */
export function driveCart(speed: number, on: Footing, aboard: boolean, click: (on: boolean) => void): void {
  const m = mixer();
  const v = Math.abs(speed);
  if (v < STILL || !m || m.ctx.state !== "running") {
    if (!running) return;
    cart!.stop();
    running = false;
    if (aboard) click(false);
    return;
  }
  cart ??= build(m);
  if (!cart) return;
  if (!running) {
    running = true;
    cart.start();
    // After a cut it is already on its way.
    if (v < 2) click(true);
  }
  cart.drive(v, on);
}
