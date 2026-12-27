/**
 * The tutorial: the player tries everything once, on the hole that is open. For that the game puts the real round aside
 * (`practise` in store.ts), so nothing that happens here is counted or saved.
 */
import { create } from "zustand";
import { isNewPlayer, saveTutorial } from "@/lib/storage";
import { timed } from "@/lib/watcher";
import { puttSpot, shotSpot } from "./drill";
import type { Vec2 } from "./geom";
import { live } from "./live";
import { lookDrill } from "./prepare";
import { useGame } from "./store";

/**
 * aim, club   the player turns the shot and picks a club
 * swing       the button starts the stroke
 * line, power the two gauges, then the ball flies
 * wind        once more from the same place, now with the wind
 * putt, roll  a putt is aimed and then struck
 * menu        scorecard and settings, on the real round again
 */
export type Step = "aim" | "club" | "swing" | "line" | "power" | "wind" | "putt" | "roll" | "menu";
/** What the player sees as one step. */
export const NUMBER: Record<Step, number> = { aim: 1, club: 2, swing: 3, line: 3, power: 4, wind: 5, putt: 6, roll: 6, menu: 7 };
export const LAST = 7;
/** Steps that end with a button, once the player has tried what they are about. All others end by themselves. */
const NEXT: Partial<Record<Step, Step | null>> = { aim: "club", club: "swing", wind: "putt", putt: "roll", menu: null };
export const waits = (step: Step): boolean => step in NEXT;
/** Steps in which the button of the stroke works. */
export const strikes = (step: Step): boolean => step === "swing" || step === "line" || step === "power" || step === "roll";

type Tutorial = {
  step: Step | null;
  /** The player has done what the step asks for. */
  tried: boolean;
  /** Begins as soon as the golfer stands over the ball the next time. */
  wanted: boolean;
};
export const useTutorial = create<Tutorial>(() => ({ step: null, tried: false, wanted: false }));

let green: Vec2 | null = null;

const go = (step: Step | null) => useTutorial.setState({ step, tried: false });

function begin(): void {
  const { world, practise } = useGame.getState();
  if (!world) return;
  saveTutorial();
  timed("tutorial", () => {
    green = puttSpot(world);
    useTutorial.setState({ step: "aim", tried: false, wanted: false });
    practise(shotSpot(world));
  });
}

/** On to what comes after the strokes. The real round is back from here on. */
function finishStrokes(): void {
  go("menu");
  useGame.getState().endPractice();
}

/** Has everything looked for that the tutorial will ask, so that nothing stands still when it begins. */
export function readyTutorial(): void {
  const { world } = useGame.getState();
  if (world) void lookDrill(world);
}

/** Somebody who has never played gets the tutorial without asking for it. */
export function offerTutorial(): void {
  if (!isNewPlayer()) return;
  saveTutorial(false);
  useTutorial.setState({ wanted: true });
}

/** Shows the tutorial from its beginning. A stroke that is on its way is played to its end first, it belongs to the round. */
export function startTutorial(): void {
  endTutorial();
  useTutorial.setState({ wanted: true });
  const { phase, cancelStroke, skip } = useGame.getState();
  if (phase === "line") cancelStroke();
  else skip();
  if (useGame.getState().phase === "aim" && useTutorial.getState().wanted) begin();
}

/** Leaves the tutorial at any moment, the round goes on as if nothing had happened. */
export function endTutorial(): void {
  useTutorial.setState({ step: null, tried: false, wanted: false });
  useGame.getState().endPractice();
}

/** The player has done what the step asks for. */
export function tried(): void {
  if (!useTutorial.getState().tried) useTutorial.setState({ tried: true });
}

/** On to the next step, once this one has been tried. */
export function nextStep(): void {
  const { step, tried: done } = useTutorial.getState();
  if (!step || !done || !waits(step)) return;
  const next = NEXT[step];
  if (!next) return endTutorial();
  if (next !== "putt") return go(next);
  if (!green) return finishStrokes();
  go(next);
  useGame.getState().practise(green);
}

useGame.subscribe(({ phase, kept, drawn }, old) => {
  if (drawn && !old.drawn && useTutorial.getState().wanted) readyTutorial();
  if (phase === old.phase) return;
  const { step, wanted } = useTutorial.getState();
  if (wanted && phase === "aim" && !kept) return begin();
  if (!step) return;
  // The course has been left, or the round was begun once more.
  if (phase === "loading" || phase === "leave") return useTutorial.setState({ step: null, tried: false });
  if (step === "menu") return;
  if (phase === "line") {
    // Keys get to the button before the tutorial does.
    if (step !== "roll") go(step === "putt" ? "roll" : "line");
  } else if (phase === "aim" && old.phase === "line" && step === "line") go("swing");
  else if (phase === "power" && step === "line") go("power");
  else if (phase === "aim" && old.phase === "pause") step === "roll" ? finishStrokes() : go("wind");
});

/** How far the player has turned the shot and moved the point of a putt since `mark` was taken. */
export type Mark = { yaw: number; wish: number };
export const markAim = (): Mark => ({ yaw: live.yaw, wish: live.wish });
export const hasAimed = (mark: Mark): boolean => Math.abs(live.yaw - mark.yaw) > 0.03 || Math.abs(live.wish - mark.wish) > 0.4;
