/** Short synthesised effects. No audio files, nothing to download. */
import { useSettings } from "@/lib/settings";
import type { ClubId } from "./clubs";
import { Surf, type SurfId } from "./surface";

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !useSettings.getState().sound) return null;
  if (!ctx) {
    if (!window.AudioContext) return null;
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

type Env = { at?: number; len: number; gain: number };

function hiss(freq: number, q: number, { at = 0, len, gain }: Env, type: BiquadFilterType = "bandpass", to = freq) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const src = a.createBufferSource();
  src.buffer = noise;
  const f = a.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(to, t + len);
  const g = a.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + len);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t, Math.random() * 0.4, len + 0.05);
}

function tone(freq: number, { at = 0, len, gain }: Env, type: OscillatorType = "sine", to = freq) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, t + len);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}

export const sound = {
  tick: () => tone(620, { len: 0.05, gain: 0.05 }, "triangle"),
  hit(club: ClubId, power: number, lie: SurfId) {
    if (club === "putter") {
      tone(980, { len: 0.06, gain: 0.12 }, "triangle", 700);
      return;
    }
    const g = 0.2 + 0.35 * power;
    if (lie === Surf.Bunker) hiss(900, 0.6, { len: 0.28, gain: g }, "lowpass", 300);
    else {
      hiss(club === "driver" ? 2400 : 1700, 1.4, { len: 0.09, gain: g });
      tone(club === "driver" ? 260 : 190, { len: 0.12, gain: g * 0.7 }, "triangle", 90);
      hiss(700, 0.5, { at: 0.02, len: 0.3, gain: 0.05 * power }, "bandpass", 1600);
    }
  },
  land(surface: SurfId, speed: number) {
    const g = Math.min(0.3, 0.03 + speed * 0.014);
    if (surface === Surf.Bunker) hiss(700, 0.7, { len: 0.22, gain: g * 1.4 }, "lowpass", 220);
    else if (surface === Surf.Path) tone(1300, { len: 0.05, gain: g }, "square", 800);
    else tone(150, { len: 0.09, gain: g * 1.6 }, "sine", 70);
  },
  tree() {
    for (let i = 0; i < 4; i++) hiss(2600 - i * 300, 1.2, { at: i * 0.045, len: 0.09, gain: 0.13 });
  },
  pole: () => tone(1900, { len: 0.35, gain: 0.12 }, "triangle", 1850),
  splash() {
    hiss(1400, 0.6, { len: 0.5, gain: 0.35 }, "lowpass", 260);
    tone(420, { at: 0.06, len: 0.18, gain: 0.1 }, "sine", 150);
  },
  cup() {
    for (let i = 0; i < 4; i++) tone(520 - i * 60, { at: i * 0.05, len: 0.05, gain: 0.16 }, "triangle", 380);
  },
  fanfare(good: boolean) {
    const notes = good ? [523, 659, 784, 1047] : [440, 392];
    notes.forEach((f, i) => tone(f, { at: 0.25 + i * 0.11, len: 0.26, gain: 0.1 }, "triangle"));
  },
};
