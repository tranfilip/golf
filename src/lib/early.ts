/**
 * Gets the game ready while the player looks through the cards, so that it begins at once with a tap on the button: its scripts,
 * the golfer and the trees, and the hole that will be played. All of that is only code and numbers. Nothing here touches the
 * graphics chip, on the home page there is no scene that it could draw.
 */
import { quiet } from "./quiet";

/** Milliseconds a card has to stay in front before its course is loaded. Whoever goes through the cards does not load them all. */
const STAYS = 500;

/** One after the other, each of them holds up the page for a moment. The large ones in the scripts of the scene come on their own. */
const SCRIPTS: (() => Promise<unknown>)[] = [
  () => import("three"),
  () => import("@react-three/fiber"),
  () => import("@/game/store"),
  () => import("@/ui/Play"),
  () => import("@/scene/GameCanvas"),
  () => import("@/scene/ahead"),
];
let next = 0;

/**
 * @param course the one in front. It is the only one that can be played, so nothing is loaded for all others.
 * @param route  gets the page of the game
 * @returns what ends it. What has been loaded stays.
 */
export function getReady(course: string, route: () => void): () => void {
  let gone = false;
  const go = async () => {
    // Every course needs the scripts, so they do not wait for the card.
    const stayed = new Promise((done) => setTimeout(done, STAYS));
    while (next < SCRIPTS.length) {
      await quiet();
      if (gone) return;
      await SCRIPTS[next]();
      next++;
    }
    await stayed;
    await quiet();
    if (gone) return;
    route();
    await (await import("@/game/store")).foresee(course, quiet, () => gone);
  };
  // Without a connection the game tells about it itself, as soon as somebody wants to play.
  void go().catch(() => {});
  return () => void (gone = true);
}
