/**
 * When the ball is in the cup, the camera cuts to the golfer, he begins to dance, and the panel with the result comes up. All
 * of it at once is too much for a single picture. So the scene goes first, and the parts of the page follow one after the
 * other, each with a picture of its own. That is over within a tenth of a second, nobody sees anything of it. Every other
 * phase is there for everybody at once.
 */
import { useSyncExternalStore } from "react";
import { nextFrame } from "@/game/frames";
import { useGame, type Phase } from "@/game/store";

/** In this order: what stands around the scene, the page as a whole, the panel with the result, and the big sign for a feat. */
const STEPS = ["hud", "page", "result", "feat"] as const;
type Step = (typeof STEPS)[number];

let phases: Record<Step, Phase> = all(useGame.getState().phase);
let stop = () => {};
const listeners = new Set<() => void>();

function all(phase: Phase): Record<Step, Phase> {
  return Object.fromEntries(STEPS.map((step) => [step, phase])) as Record<Step, Phase>;
}
function tell(now: Record<Step, Phase>): void {
  phases = now;
  for (const told of listeners) told();
}

useGame.subscribe(({ phase }, before) => {
  if (phase === before.phase) return;
  stop();
  // In a hidden page there are no pictures that anybody could wait for.
  if (phase !== "holed" || before.phase !== "pause" || document.hidden) return tell(all(phase));
  let n = 0;
  const next = () => {
    const step = STEPS[n++];
    if (n < STEPS.length) stop = nextFrame(next);
    tell({ ...phases, [step]: phase });
  };
  stop = nextFrame(next);
});

const listen = (told: () => void) => {
  listeners.add(told);
  return () => void listeners.delete(told);
};
/** The phase of the game as this part of the page knows it. */
export function usePhase(step: Step): Phase {
  const now = () => phases[step];
  return useSyncExternalStore(listen, now, now);
}
/** Whether it is this one. Whoever asks only for that has nothing to do when one of the others follows another. */
export function useIsPhase(step: Step, phase: Phase): boolean {
  const now = () => phases[step] === phase;
  return useSyncExternalStore(listen, now, now);
}
