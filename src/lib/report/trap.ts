/**
 * Catches mistakes of the game and tells Sentry about them. This part is tiny and has nothing of Sentry in it: two listeners and a short list.
 * The rest is in send.ts and comes only when there is something to send, and never while a hole is being played, see `gate`. Without a DSN
 * nothing of this does anything.
 *
 * What Sentry would install by itself must stay out: it wraps requestAnimationFrame, timers and all listeners, so it would run in every picture.
 */
import { gate } from "@/lib/account/gate";
import { quiet } from "@/lib/quiet";
import { VERSION } from "@/lib/version";
import { RATE } from "./clean";

export type Slip = {
  type: string; message: string; stack?: string;
  /** Milliseconds. */
  at: number;
  version: string; path: string;
  /** Which part of the game has noticed it. Null when nobody has. */
  where: string | null;
  /** Whether a hole was being played. */
  hole: boolean;
};

/** Sent from one page at most. A mistake in every picture would never end. */
const MOST = 5;
/** Milliseconds until a mistake is sent. The ball has just dropped, or the page is still busy with what went wrong. */
const SOON = 1500;
/** Milliseconds after the page has been loaded until its times are read. */
const SETTLED = 3000;
/** For those that could not be sent before the page was closed. */
const LEFT = "golfingers.slips";

/** Nothing that the game could do anything about: no connection, somebody has left, or an extension of the browser. */
const NOISE = /^Script error\.?$|ResizeObserver loop|Failed to fetch|Load failed|NetworkError|network connection|The operation was aborted|AbortError/i;
const STRANGE = /\b[\w-]+-extension:\/\//;

let told: Slip[] = [];
let waiting: Slip[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;

/** Tells Sentry about something that has gone wrong, sooner or later. Costs next to nothing, also during a hole. */
export function report(error: unknown, where: string | null = null): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN || typeof window === "undefined" || told.length >= MOST) return;
  const known = error instanceof Error ? error : null;
  const type = known?.name ?? "Error";
  const message = known?.message ?? (typeof error === "string" ? error : String((error as { message?: unknown } | null)?.message ?? error));
  for (const slip of told) if (slip.message === message && slip.type === type) return;
  if (NOISE.test(type) || NOISE.test(message) || STRANGE.test(known?.stack ?? "")) return;
  const slip: Slip = { type, message, stack: known?.stack, at: Date.now(), version: VERSION, path: location.pathname, where, hole: !gate.open };
  told.push(slip);
  waiting.push(slip);
  soon();
}

/** While a hole is being played there is not even a clock. It begins when the ball is in. */
function soon(): void {
  if (!waiting.length || !gate.open) return;
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), SOON);
}

const mayGo = () => gate.open && navigator.onLine !== false;

async function flush(): Promise<void> {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN || sending || !mayGo()) return;
  sending = true;
  try {
    await quiet();
    if (!mayGo()) return;
    const { send } = await import("./send");
    if (!mayGo()) return;
    const all = waiting;
    waiting = [];
    forget();
    await send(all);
  } catch {
    // What is still waiting goes the next time.
  } finally {
    sending = false;
  }
}

function forget(): void {
  try {
    window.localStorage.removeItem(LEFT);
  } catch {}
}
/** Whoever closes the game after a mistake is just the one to hear from. */
function keep(): void {
  if (!waiting.length) return;
  try {
    window.localStorage.setItem(LEFT, JSON.stringify(waiting));
  } catch {}
}
function takeLeft(): void {
  try {
    const left: unknown = JSON.parse(window.localStorage.getItem(LEFT) ?? "[]");
    if (Array.isArray(left)) waiting.push(...(left as Slip[]).filter((s) => typeof s?.message === "string" && typeof s.at === "number").slice(0, MOST));
  } catch {
    forget();
  }
}

/** For the very start of the page, see instrumentation-client.ts. */
export function setTrap(): void {
  const test = new URLSearchParams(location.search).has("sentry-test");
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
    if (test) console.warn("Sentry is off: this build had no usable NEXT_PUBLIC_SENTRY_DSN, see its log.");
    return;
  }
  window.addEventListener("error", (e) => report(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
  window.addEventListener("online", soon);
  window.addEventListener("pagehide", keep);
  document.addEventListener("visibilitychange", () => document.hidden && keep());
  gate.opened = soon;
  takeLeft();
  soon();

  // `?sentry-test` in the address: a mistake on purpose, to see that they arrive. It goes the way of all others.
  if (test) {
    const fail = () => report(new Error("Golfingers Sentry test"), "test");
    if (document.readyState === "complete") fail();
    else window.addEventListener("load", fail, { once: true });
  }

  // How long the page took to load, for a few of them. Not where a hole is about to begin.
  const dice = Math.random();
  if (dice >= RATE || /\/hra\//.test(location.pathname)) return;
  const time = () => setTimeout(async () => {
    await quiet();
    if (mayGo()) await import("./send").then((m) => (mayGo() ? m.sendTimes(dice) : undefined)).catch(() => {});
  }, SETTLED);
  if (document.readyState === "complete") time();
  else window.addEventListener("load", time, { once: true });
}
