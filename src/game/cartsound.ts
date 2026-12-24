/**
 * The golf cart is electric. Its motor is a clear quiet tone that climbs with the speed, under it the tyres brush
 * through the grass or roll along the path. A relay clicks when it sets off and when it stops.
 */
import { take } from "./bank";
import { clamp } from "./geom";
import { mixer, type Mixer } from "./mixer";
import type { SoundName } from "./synth";

/** Hz of the motor at walking pace and how many more each m/s adds. */
const TONE = [105, 25] as const;
/** The tones of the motor: how many times higher, how loud. The highest one are the gears. No two lie close together, that would rumble like an engine. */
const PARTS: [type: OscillatorType, times: number, gain: number][] = [["sine", 1, 0.62], ["triangle", 2, 0.3], ["sine", 5.02, 0.035]];
const HUM = 0.034;
const TYRES = { tyreGrass: 0.085, tyrePath: 0.065 } as const;
/** Slower than this, in m/s, counts as standing. */
const STILL = 0.15;
/** Fastest the cart drives. */
const TOP = 10.5;

/** What the motor does at a speed: its pitch in Hz and how loud it is, from 0 to 1. */
export const motorAt = (speed: number) => {
  const v = clamp(Math.abs(speed), 0, TOP);
  return { hz: TONE[0] + TONE[1] * v, loud: v < STILL ? 0 : 0.35 + 0.65 * (v / TOP) };
};

function build({ ctx, effects }: Mixer) {
  const out = ctx.createGain();
  out.connect(effects);
  const silent = () => {
    const g = ctx.createGain();
    g.gain.value = 0;
    return g;
  };
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.Q.value = 0.4;
  soft.frequency.value = 500;
  const hum = silent();
  soft.connect(hum).connect(out);
  const tones = PARTS.map(([type, times, gain]) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = TONE[0] * times;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(soft);
    osc.start();
    return { osc, times };
  });
  const tyre = (name: SoundName) => {
    const src = ctx.createBufferSource();
    src.buffer = take(name);
    src.loop = true;
    const g = silent();
    src.connect(g).connect(out);
    src.start();
    return { src, g };
  };
  const tyres = { tyreGrass: tyre("tyreGrass"), tyrePath: tyre("tyrePath") };
  return {
    /** Everything glides, so neither the pitch nor the change from grass to path ever jumps. */
    drive(speed: number, onPath: boolean) {
      const t = ctx.currentTime;
      const { hz: even, loud } = motorAt(speed);
      // The ground is never quite flat. Without this the motor would sound like a test tone.
      const hz = even * (1 + 0.006 * Math.sin(t * 4.3) + 0.004 * Math.sin(t * 11.7));
      for (const { osc, times } of tones) osc.frequency.setTargetAtTime(hz * times, t, 0.09);
      soft.frequency.setTargetAtTime(420 + hz * 2.2, t, 0.09);
      hum.gain.setTargetAtTime(HUM * loud, t, 0.1);
      const v = clamp(speed / TOP, 0, 1);
      for (const name of ["tyreGrass", "tyrePath"] as const) {
        const { src, g } = tyres[name];
        g.gain.setTargetAtTime((name === "tyrePath") === onPath ? TYRES[name] * v : 0, t, 0.14);
        src.playbackRate.setTargetAtTime(0.7 + 0.5 * v, t, 0.14);
      }
    },
    stop() {
      const t = ctx.currentTime;
      out.gain.setTargetAtTime(0, t, 0.09);
      for (const node of [...tones.map((p) => p.osc), tyres.tyreGrass.src, tyres.tyrePath.src]) node.stop(t + 0.8);
      tones[0].osc.onended = () => out.disconnect();
    },
  };
}

let running: ReturnType<typeof build> | null = null;

/**
 * Called every frame.
 * @param aboard whether somebody is still at the cart. If not, the film was cut and nobody hears it stop.
 * @param click  plays the relay
 */
export function driveCart(speed: number, onPath: boolean, aboard: boolean, click: (on: boolean) => void): void {
  const m = mixer();
  const v = Math.abs(speed);
  if (v < STILL || !m || m.ctx.state !== "running") {
    if (!running) return;
    running.stop();
    running = null;
    if (aboard) click(false);
    return;
  }
  if (!running) {
    running = build(m);
    // After a cut it is already on its way.
    if (v < 2) click(true);
  }
  running.drive(v, onPath);
}
