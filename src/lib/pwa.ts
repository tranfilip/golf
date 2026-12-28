/** The game as an application: installing it and keeping it on the device. How it gets a new version is in version.ts. */
import { create } from "zustand";
import { watchVersion } from "./version";

/** Chrome and its relatives hand over the question whether to install the game, to be asked when it suits. */
type Offer = Event & { prompt(): Promise<unknown> };

type Store = {
  /** How the game can be installed here: the system asks, or the player is told where to tap. Null where it is installed already or cannot be. */
  install: "ask" | "ios" | null;
};
export const usePwa = create<Store>(() => ({ install: null }));

/** The offer may come before the scripts of the game have been loaded. This line in the page keeps it for them. */
export const KEEP_OFFER = 'addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.installOffer=e})';

let offer: Offer | null = null;

const page = () => window as Window & { installOffer?: Offer | null };
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** An iPad says that it is a Mac, but no Mac can be touched. */
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function watchInstall(): () => void {
  const look = () => {
    offer = page().installOffer ?? null;
    usePwa.setState({ install: isInstalled() ? null : offer ? "ask" : isApple() ? "ios" : null });
  };
  // The line in the page hears of it first.
  const done = () => {
    page().installOffer = null;
    usePwa.setState({ install: null });
  };
  look();
  window.addEventListener("beforeinstallprompt", look);
  window.addEventListener("appinstalled", done);
  return () => {
    window.removeEventListener("beforeinstallprompt", look);
    window.removeEventListener("appinstalled", done);
  };
}

/** Lets the system ask whether to install the game. It can be asked only once, after a no the browser makes a new offer when it likes. */
export async function askInstall(): Promise<void> {
  const now = offer;
  if (!now) return;
  offer = page().installOffer = null;
  usePwa.setState({ install: null });
  await now.prompt().catch(() => {});
}

const worker = () => (process.env.NODE_ENV === "production" && "serviceWorker" in navigator ? navigator.serviceWorker : null);

/** Puts the service worker beside the game. It takes over at once, see src/pwa/worker.js, the page itself follows in version.ts. */
function register(): () => void {
  const sw = worker();
  if (!sw) return () => {};
  // The game runs without it too, only not without a connection.
  const start = () => void sw.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  // First the page, then the copy of it.
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
  return () => window.removeEventListener("load", start);
}

export function startPwa(): () => void {
  const ends = [watchInstall(), register(), watchVersion()];
  return () => ends.forEach((end) => end());
}

/** From now on this course can be played without a connection. */
export function keepCourse(course: string): void {
  void worker()?.ready.then((r) => r.active?.postMessage({ type: "keep", course }));
}
