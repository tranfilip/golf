/**
 * What a sound goes through on its way to the desk: a filter that dulls it, its loudness and, for whatever calls from
 * somewhere around the course, the side it comes from. Hundreds of sounds are heard in a round, and new nodes for every
 * one of them would have to be cleared away in the middle of the game. So they are made once and handed on from sound to
 * sound. Only the source itself has to be new each time, a browser does not let it start twice.
 */
export type Voice = { tone: BiquadFilterNode; g: GainNode; /** Null for those that are heard from the middle. */ side: StereoPannerNode | null };
/** Those that nobody uses right now, for each place they lead to: without a side and with one. */
const free = new WeakMap<AudioNode, [Voice[], Voice[]]>();

function make(out: AudioNode, placed: boolean): Voice {
  const { context } = out;
  const tone = context.createBiquadFilter();
  tone.type = "lowpass";
  const g = context.createGain();
  tone.connect(g);
  const side = placed ? context.createStereoPanner() : null;
  (side ? g.connect(side) : g).connect(out);
  return { tone, g, side };
}

/**
 * Gets a source for one sound, already connected to a voice that goes back to the others when the sound is over.
 * @param out  where it is heard
 * @param dull whether it goes through the filter. If not, nothing at all happens to its tone.
 */
export function speak(out: AudioNode, buffer: AudioBuffer, dull: boolean, placed = false): Voice & { src: AudioBufferSourceNode } {
  let lists = free.get(out);
  if (!lists) free.set(out, (lists = [[], []]));
  const list = lists[placed ? 1 : 0];
  const voice = list.pop() ?? make(out, placed);
  const src = out.context.createBufferSource();
  src.buffer = buffer;
  src.connect(dull ? voice.tone : voice.g);
  src.onended = () => {
    src.onended = null;
    src.disconnect();
    // Whoever had it before may have left it on its way to somewhere.
    for (const param of [voice.tone.frequency, voice.g.gain, voice.side?.pan]) param?.cancelScheduledValues(0);
    list.push(voice);
  };
  return { ...voice, src };
}

/** Changes that nobody hears do not even get to the sound card, and more of them in a second would not sound any smoother. */
const EVERY = 0.05;
const HEARD = 0.002;
/** Something about a sound that follows the picture, such as the pitch of a motor. It always glides there. */
export class Glide {
  private goal = NaN;
  private at = -Infinity;
  constructor(private readonly param: AudioParam, private readonly follow: number) {}

  /** Called as often as one likes. */
  to(goal: number, now: number): void {
    if (goal === this.goal || (now >= this.at && now - this.at < EVERY)) return;
    if (goal && Math.abs(goal - this.goal) < Math.abs(this.goal) * HEARD) return;
    this.goal = goal;
    this.at = now;
    this.param.setTargetAtTime(goal, now, this.follow);
  }
  /** Is there at once. */
  set(value: number): void {
    this.param.cancelScheduledValues(0);
    this.param.value = this.goal = value;
    this.at = -Infinity;
  }
}

/** Something that goes on for a while and comes back later, such as the motor of the cart. While nobody hears it, it is taken off the desk and costs nothing. */
export class Loop {
  private readonly out: GainNode;
  private away: ReturnType<typeof setTimeout> | undefined;
  private on = false;
  constructor(private readonly ctx: AudioContext, private readonly to: AudioNode, private readonly fade: number) {
    this.out = ctx.createGain();
  }
  get input(): AudioNode {
    return this.out;
  }
  /** True when it begins anew. If it has only just stopped, it simply gets louder again: a jump in between would be heard as a crack. */
  start(): boolean {
    clearTimeout(this.away);
    const { gain } = this.out;
    if (this.on) {
      gain.setTargetAtTime(1, this.ctx.currentTime, this.fade / 2);
      return false;
    }
    gain.cancelScheduledValues(0);
    gain.value = 1;
    this.out.connect(this.to);
    return (this.on = true);
  }
  stop(): void {
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, this.fade);
    clearTimeout(this.away);
    this.away = setTimeout(() => {
      this.out.disconnect();
      this.on = false;
    }, this.fade * 9000);
  }
}
