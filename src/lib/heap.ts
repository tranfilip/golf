/**
 * The memory of JavaScript, and when the browser tidies it up. It does that whenever it likes, and if it looks at all there is,
 * the page stands still for 60 to 80 ms on a phone. In Safari two things decide how soon that happens again: how much has come since
 * the last time, and how much of all there was turned out to be rubbish then. After a hole has been loaded both are a lot.
 */
import { WEBKIT } from "./engine";

const MB = 2 ** 20;
/** How long it may take behind the curtain in milliseconds, and how much memory may be asked for in one go and altogether. */
const LIMIT = { time: 900, chunk: 32 * MB, bytes: 4096 * MB };
/** The next task. Safari makes everybody wait a few milliseconds who asks for a timer again and again. */
const next = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
/** The same, but with a little time in between for the browser: part of its work goes on beside the page. */
const later = () => new Promise<void>((done) => setTimeout(done));
/** Has to be a function of its own: what is still in the variables of a running one is never tidied up. */
const lost = () => new WeakRef({});
/** Whether nobody has it any more. To ask that keeps it for the moment, so nothing may be tidied up before the next task. */
const isGone = (ref: WeakRef<object>) => !ref.deref();
type Buffer = ArrayBuffer & { resize?(bytes: number): void };
/** One that could be resized is only reserved until somebody writes to it. Any other one Safari may fill with zeros, and then it really takes up memory. */
const ask = () => new (ArrayBuffer as new (bytes: number, how: { maxByteLength: number }) => Buffer)(LIMIT.chunk, { maxByteLength: LIMIT.chunk });

/** What one attempt has come to. */
type Round = { full: boolean; bytes: number };
/**
 * Asks for memory that nobody uses until the browser has looked at everything there is. Nothing is ever written to it, so there is
 * none behind it, the browser only counts it.
 * @param keep whether all of it counts as used while the browser looks. Then it finds hardly any rubbish.
 */
async function round(keep: boolean, until: number, most: number): Promise<Round> {
  // Two generations: what has been found once is not looked at again until the browser looks at everything.
  let old: object | null = {};
  const elder = new WeakRef(old);
  let young = lost();
  let held: Buffer[] = [];
  let bytes = 0;
  const drop = () => {
    // This takes effect at once, to forget them only when the browser comes across them.
    for (const b of held) b.resize?.(0);
    held = [];
  };
  try {
    while (bytes < most && performance.now() < until) {
      held.push(ask());
      bytes += LIMIT.chunk;
      if (!old && !keep) drop();
      await later();
      if (old && isGone(young)) {
        old = null;
        if (!keep) drop();
      } else if (!old && isGone(elder)) return { full: true, bytes };
      await next();
    }
  } catch {
    // There is no more to be had.
  } finally {
    drop();
  }
  return { full: false, bytes };
}

/**
 * Behind the curtain, where nobody sees a picture stand still: has Safari tidy up everything now, so that it does not come to
 * mind in the middle of a stroke. The first time takes away what the loading has left behind. The second time it finds next
 * to nothing, and concludes from that that it is not worth it for a long while.
 */
export async function tidyUp(gone: () => boolean = () => false): Promise<Round[]> {
  if (!WEBKIT || typeof WeakRef === "undefined") return [];
  const from = performance.now();
  const rounds: Round[] = [];
  let left = LIMIT.bytes;
  for (const keep of [false, true]) {
    if (gone()) break;
    const done = await round(keep, from + LIMIT.time, left);
    rounds.push(done);
    left -= done.bytes;
    if (!done.full) break;
  }
  return rounds;
}
