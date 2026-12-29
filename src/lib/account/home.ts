/** When the account is asked on the home page. Nobody plays there. */
import { course } from "@/lib/version";
import { quiet } from "@/lib/quiet";
import { signedIn } from "./state";

/** Milliseconds between two looks when somebody only switches between applications. */
const AGAIN = 30_000;

/**
 * Keeps this device and the account the same for as long as nothing is open on the home page.
 * @param changed called when something new has come from the account
 * @returns what ends it
 */
export function keepInStep(changed: () => void): () => void {
  let gone = false;
  let busy = false;
  let last = -Infinity;
  const still = () => !gone && !course.open;
  const run = async () => {
    if (busy || !still() || document.hidden || navigator.onLine === false || !signedIn()) return;
    busy = true;
    try {
      await quiet();
      if (!still()) return;
      last = performance.now();
      const { syncAll } = await import("./sync");
      if ((await syncAll(still)) && still()) changed();
    } catch {
      // Everything is on the device. The next look sends it.
    } finally {
      busy = false;
    }
  };
  const back = () => void (performance.now() - last > AGAIN && run());
  const online = () => void run();
  void run();
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", back);
  return () => {
    gone = true;
    window.removeEventListener("online", online);
    document.removeEventListener("visibilitychange", back);
  };
}
