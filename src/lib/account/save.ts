/** Sends what has just been played to the account. For the game itself, so without anything that a player without an account would have to load. */
import { gate } from "./gate";
import { signedIn } from "./state";

/** Milliseconds after a hole until it is sent. The golfer has just begun to dance, and the ball that has stopped has to be saved here first. */
const SOON = 1500;

let owed: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Behind the loading screen: has the code there before the first hole is over. */
export const warmUp = async (): Promise<unknown> => signedIn() && import("./sync");

/** Sends the round on this course a moment later, or behind the curtain if that comes first. */
export function saveSoon(courseId: string): void {
  if (!signedIn()) return;
  owed = courseId;
  clearTimeout(timer);
  timer = setTimeout(saveNow, SOON);
}

/** Sends what is owed, unless a hole is already being played. Then it goes after that one. */
export function saveNow(): void {
  clearTimeout(timer);
  const courseId = owed;
  if (!courseId || !gate.open || navigator.onLine === false) return;
  owed = null;
  void import("./sync").then((m) => m.sendRound(courseId)).catch(() => void (owed ??= courseId));
}
