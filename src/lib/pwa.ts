/** The game as an application: installing it, keeping it on the device and getting a new version. */
import { create } from "zustand";

/** Chrome and its relatives hand over the question whether to install the game, to be asked when it suits. */
type Offer = Event & { prompt(): Promise<unknown> };

type Store = {
  /** How the game can be installed here: the system asks, or the player is told where to tap. Null where it is installed already or cannot be. */
  install: "ask" | "ios" | null;
  /** A newer version lies ready and waits until the player wants it. */
  fresh: ServiceWorker | null;
};
export const usePwa = create<Store>(() => ({ install: null, fresh: null }));

/** The offer may come before the scripts of the game have been loaded. This line in the page keeps it for them. */
export const KEEP_OFFER = 'addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.installOffer=e})';

/** A game that stays open for days looks for a new version when somebody comes back to it, but not more often than this, in milliseconds. */
const LOOK_EVERY = 30 * 60_000;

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

function watchVersion(): () => void {
  const sw = worker();
  if (!sw) return () => {};
  let gone = false;
  let registration: ServiceWorkerRegistration | undefined;
  let looked = Date.now();
  const back = () => {
    if (document.hidden || !registration || Date.now() - looked < LOOK_EVERY) return;
    looked = Date.now();
    registration.update().catch(() => {});
  };
  const start = async () => {
    try {
      registration = await sw.register("/sw.js", { updateViaCache: "none" });
    } catch {
      // The game runs without it too, only not without a connection.
      return;
    }
    const r = registration;
    // Some browsers that keep the worker away answer with nothing.
    if (!r) return;
    const look = () => {
      // The very first one is no news, there has been nothing before it.
      if (!gone && r.waiting && sw.controller) usePwa.setState({ fresh: r.waiting });
    };
    look();
    r.addEventListener("updatefound", () => r.installing?.addEventListener("statechange", look));
  };
  // First the page, then the copy of it.
  if (document.readyState === "complete") void start();
  else window.addEventListener("load", start, { once: true });
  document.addEventListener("visibilitychange", back);
  return () => {
    gone = true;
    window.removeEventListener("load", start);
    document.removeEventListener("visibilitychange", back);
  };
}

export function startPwa(): () => void {
  const ends = [watchInstall(), watchVersion()];
  return () => ends.forEach((end) => end());
}

/** Changes to the version that lies ready. Only this page is loaded again, others go on with what they have. */
export function takeFresh(): void {
  const { fresh } = usePwa.getState();
  if (!fresh) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  fresh.postMessage({ type: "refresh" });
}

/** From now on this course can be played without a connection. */
export function keepCourse(course: string): void {
  void worker()?.ready.then((r) => r.active?.postMessage({ type: "keep", course }));
}
