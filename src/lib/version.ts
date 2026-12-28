/**
 * Moves an open game on to a newer version, without asking and never while somebody plays a hole.
 *
 * Whoever opens the game gets the newest pages from the server anyway, see src/pwa/worker.js. This is for a game that stays
 * open: it looks what is on the server while nobody plays, and loads the page again on the home page, see `renewAtHome`, or
 * behind the curtain between two holes, see `change` in src/game/store.ts. The round is in localStorage by then.
 */
import { hush } from "./hush";

/** The commit this game was built from, see next.config.ts. */
export const VERSION = process.env.NEXT_PUBLIC_VERSION || "dev";

/** All in milliseconds. */
const TIME = {
  /** Between two looks while the game is open. */
  every: 5 * 60_000,
  /** After which a look is too old to load the page again because of it. */
  old: 30_000,
  /** The longest wait for the server and for the new files behind the curtain. */
  look: 1500,
  files: 4000,
  /** Before the same version is tried again. The server may still have handed out the old page. */
  again: 10 * 60_000,
  /** Without a touch on the home page. */
  idle: 2000,
};
const TRIED = "golfingers.renewed";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const worker = () => (process.env.NODE_ENV === "production" && typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : null);

/** What is known about the server. `reached` tells whether it has answered the last time. */
const server = { version: null as string | null, reached: false, at: -Infinity };
let looking: Promise<void> | null = null;
let updating: Promise<unknown> = Promise.resolve();
/** Whether a course is open. Nothing is loaded then until the ball is in the hole. */
export const course = { open: false };

export const versionOnServer = (): string | null => server.version;
/** Whether the server has another version than the one that runs. An older one counts too, somebody has taken the last one back. */
export const isStale = (): boolean => server.version !== null && server.version !== VERSION;

async function ask(): Promise<void> {
  server.reached = false;
  try {
    const answer = await fetch("/version.json", { cache: "no-store" });
    const { version } = (answer.ok ? await answer.json() : {}) as { version?: unknown };
    if (typeof version !== "string") return;
    Object.assign(server, { version, reached: true, at: Date.now() });
    // The files come in the background, so that the page is quickly there again.
    if (isStale()) updating = Promise.resolve(worker()?.getRegistration()).then((r) => r?.update()).catch(() => {});
  } catch {
    // Without a connection the game stays as it is.
  }
}

/** Asks the server which version it has. */
export function lookForNew(): Promise<void> {
  if (VERSION === "dev") return Promise.resolve();
  return (looking ??= ask().finally(() => void (looking = null)));
}

/** Waits until the new service worker has everything and has taken over. */
async function files(): Promise<void> {
  await updating;
  const r = await worker()?.getRegistration();
  const next = r && [r.installing, r.waiting, r.active].find((w) => w && w.state !== "activated");
  if (!next) return;
  await new Promise<void>((done) => next.addEventListener("statechange", () => (next.state === "activated" || next.state === "redundant") && done()));
}

/** Remembers that this version has been tried, so that the page is never loaded over and over again. False where that is not possible or has just been done. */
function mayTry(version: string): boolean {
  try {
    const [last, at] = (window.sessionStorage.getItem(TRIED) ?? "").split(" ");
    if (last === version && Date.now() - Number(at) < TIME.again) return false;
    window.sessionStorage.setItem(TRIED, `${version} ${Date.now()}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the page again if there is a newer version. Whoever calls this has saved everything.
 * @param still whether this is still a good moment, asked right before
 */
export async function takeNew(still: () => boolean): Promise<void> {
  if (looking || (isStale() && Date.now() - server.at > TIME.old)) await Promise.race([lookForNew(), wait(TIME.look)]);
  if (!isStale() || !server.reached) return;
  await Promise.race([files().catch(() => {}), wait(TIME.files)]);
  if (!still() || !mayTry(server.version!)) return;
  location.reload();
  // The page goes on for a moment. Nothing new may begin in it.
  await wait(TIME.files);
}

/** Looks for a new version from time to time and whenever somebody comes back, but not while a course is open: there it is done after each hole. */
export function watchVersion(): () => void {
  const look = () => void (!document.hidden && !course.open && lookForNew());
  const timer = setInterval(look, TIME.every);
  document.addEventListener("visibilitychange", look);
  // Safari may show a page again just as it was left.
  window.addEventListener("pageshow", look);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("pageshow", look);
  };
}

const TOUCHES = ["pointerdown", "pointermove", "wheel", "keydown", "input"] as const;
/** For the home page while nothing is open on it: takes the new version as soon as nobody touches anything. */
export function renewAtHome(): () => void {
  let touched = -Infinity;
  let gone = false;
  let busy = false;
  const touch = () => void (touched = performance.now());
  const quiet = () =>
    !gone && !course.open && !hush.on && performance.now() - touched > TIME.idle && ![...document.querySelectorAll("input")].some((field) => field.value || field === document.activeElement);
  for (const e of TOUCHES) window.addEventListener(e, touch, { capture: true, passive: true });
  void lookForNew();
  const timer = setInterval(() => {
    if (busy || !isStale() || !quiet()) return;
    busy = true;
    void takeNew(quiet).finally(() => void (busy = false));
  }, 1000);
  return () => {
    gone = true;
    clearInterval(timer);
    for (const e of TOUCHES) window.removeEventListener(e, touch, { capture: true });
  };
}
