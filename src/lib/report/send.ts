/**
 * Hands mistakes over to Sentry. Loaded only when there is one, see trap.ts. A client of its own instead of `Sentry.init`: it has no integrations,
 * so it wraps nothing, listens to nothing and has no clocks.
 */
import { BrowserClient, captureException, defaultStackParser, flush, makeFetchTransport, Scope, startInactiveSpan, withScope } from "@sentry/nextjs";
import { whoIsIn } from "@/lib/account/state";
import { VERSION } from "@/lib/version";
import { NOTHING, RATE, scrub } from "./clean";
import type { Slip } from "./trap";

type EventProcessor = Parameters<Scope["addEventProcessor"]>[0];

/** The longest wait for the server, in milliseconds. */
const PATIENCE = 4000;

const client = new BrowserClient({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  release: VERSION,
  environment: process.env.NEXT_PUBLIC_ENVIRONMENT,
  transport: makeFetchTransport,
  stackParser: defaultStackParser,
  integrations: [],
  sendClientReports: false,
  dataCollection: NOTHING,
  tracesSampleRate: RATE,
  // Otherwise times would go in pieces, by a clock.
  traceLifecycle: "static",
  beforeSend: scrub,
  beforeSendTransaction: scrub,
});
client.init();

/**
 * Tells players apart without telling who they are. The number of the account itself would not do: together with the nickname everybody can read it.
 */
async function nobody(): Promise<string | null> {
  const user = whoIsIn();
  if (!user || !globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`golfingers:${user.id}`));
  return [...new Uint8Array(hash, 0, 8)].map((n) => n.toString(16).padStart(2, "0")).join("");
}

function scopeOf(id: string | null, path: string, more?: EventProcessor): Scope {
  const scope = new Scope();
  scope.setClient(client);
  if (id) scope.setUser({ id });
  // Sentry reads the browser and the system out of the name that the browser gives itself.
  scope.addEventProcessor((event) => ({ ...event, request: { url: location.origin + path, headers: { "User-Agent": navigator.userAgent } } }));
  if (more) scope.addEventProcessor(more);
  return scope;
}

export async function send(slips: readonly Slip[]): Promise<void> {
  const id = await nobody();
  const here = new Scope();
  here.setClient(client);
  for (const { type, message, stack, at, version, path, where, hole } of slips) {
    const error = Object.assign(new Error(message), { name: type, stack: stack ?? "" });
    const scope = scopeOf(id, path, (event) => ({ ...event, timestamp: at / 1000, release: version }));
    scope.setTags({ hole, ...(where && { where }) });
    withScope(scope, () => captureException(error, { mechanism: { type: where ? "generic" : "auto.browser.global_handlers", handled: where !== null } }));
  }
  await withScope(here, () => flush(PATIENCE));
}

/** @param dice what has decided that this page is one of the few, so that Sentry comes to the same answer */
export async function sendTimes(dice: number): Promise<void> {
  const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (!nav?.loadEventEnd) return;
  const at = (ms: number) => performance.timeOrigin + ms;
  const scope = scopeOf(null, location.pathname);
  scope.setPropagationContext({ traceId: crypto.randomUUID().replaceAll("-", ""), sampleRand: dice });
  withScope(scope, () => {
    const page = startInactiveSpan({ name: location.pathname, op: "pageload", startTime: at(0), forceTransaction: true, attributes: { "sentry.source": "url" } });
    const part = (name: string, from: number, to: number) => to > from && startInactiveSpan({ name, op: "browser", startTime: at(from), parentSpan: page }).end(at(to));
    part("connect", nav.fetchStart, nav.requestStart);
    part("request", nav.requestStart, nav.responseStart);
    part("response", nav.responseStart, nav.responseEnd);
    part("dom", nav.responseEnd, nav.domContentLoadedEventEnd);
    part("load", nav.domContentLoadedEventEnd, nav.loadEventEnd);
    const paint = performance.getEntriesByName("first-contentful-paint")[0];
    if (paint) part("first contentful paint", 0, paint.startTime);
    page.end(at(nav.loadEventEnd));
  });
  await client.flush(PATIENCE);
}
