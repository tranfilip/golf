/**
 * Quiet moments on the home page. Whatever is got ready there in advance waits for one, so that the strip of cards never has to
 * wait for it. Nothing here is for the game itself, see ahead.ts for that.
 */
import { hush } from "./hush";

/** Milliseconds without a touch after which the player is only looking. */
const STILL = 400;
/** Longest wait for a browser that has something to do all the time, in milliseconds. */
const PATIENCE = 600;

let touched = -Infinity;
let holds = false;
let listening = false;
function listen(): void {
  if (listening) return;
  listening = true;
  const touch = () => void (touched = performance.now());
  const down = () => (touch(), void (holds = true));
  const up = () => (touch(), void (holds = false));
  const how = { capture: true, passive: true };
  window.addEventListener("pointerdown", down, how);
  for (const e of ["pointerup", "pointercancel"] as const) window.addEventListener(e, up, how);
  for (const e of ["wheel", "keydown"] as const) window.addEventListener(e, touch, how);
}

/** Whether the strip stands still and nobody touches anything. */
export const isQuiet = (): boolean => !hush.on && !holds && performance.now() - touched > STILL;

const breath = () =>
  new Promise<void>((done) => {
    // Safari does not tell when it is idle.
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => done(), { timeout: PATIENCE });
    else setTimeout(done, 50);
  });

/** Waits for the next quiet moment. */
export async function quiet(): Promise<void> {
  listen();
  do await breath();
  while (!isQuiet() && (await new Promise<void>((done) => setTimeout(done, 60)), true));
}

/** Waits only until the strip stands still. */
export async function settled(): Promise<void> {
  while (hush.on) await new Promise<void>((done) => setTimeout(done, 16));
}
