/** What must never get to Sentry, on the page and on the server alike. */
import type { BrowserOptions } from "@sentry/nextjs";

type Mistake = Parameters<NonNullable<BrowserOptions["beforeSend"]>>[0];
type Times = Parameters<NonNullable<BrowserOptions["beforeSendTransaction"]>>[0];

/**
 * Since version 11 of its kit Sentry collects all of this unless it is told not to. There used to be `sendDefaultPii: false` for it.
 * Without `userInfo` Sentry does not write down the IP address either.
 */
export const NOTHING = {
  userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false }, databaseQueryData: false, queues: false, hostName: false, stackFrameVariables: false,
};

/** Share of page loads and of requests on the server whose times are sent. */
export const RATE = 0.05;

/** Takes out e-mails, keys and whatever stands behind the path in an address: links from e-mails and questions to the account have all of it there. */
export const clean = (text: string): string =>
  text
    .replace(/(\b[a-z][\w+.-]*:\/\/[^\s?#"'`()<>]+)[?#][^\s"'`()<>]*/gi, "$1")
    .replace(/\beyJ[\w-]+(\.[\w-]+)*/g, "[key]")
    .replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "[e-mail]");

/** The last look at everything before it is sent. */
export function scrub<T extends Mistake | Times>(event: T): T {
  for (const e of event.exception?.values ?? []) if (e.value) e.value = clean(e.value);
  if (event.message) event.message = clean(event.message);
  if (event.transaction) event.transaction = clean(event.transaction);
  const { id } = event.user ?? {};
  event.user = id ? { id } : undefined;
  const { url, method, headers } = event.request ?? {};
  const agent = headers?.["User-Agent"];
  event.request = url || method ? { method, url: url && clean(url).replace(/[?#].*/, ""), ...(agent && { headers: { "User-Agent": agent } }) } : undefined;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.server_name;
  return event;
}
