/** Mistakes on the server. Nearly all pages are made while the game is being built, so there is little that could go wrong. */
import { captureRequestError, init } from "@sentry/nextjs";
import { VERSION } from "@/lib/version";
import { NOTHING, RATE, scrub } from "./clean";

export const start = () =>
  init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    release: VERSION,
    environment: process.env.NEXT_PUBLIC_ENVIRONMENT,
    dataCollection: NOTHING,
    tracesSampleRate: RATE,
    traceLifecycle: "static",
    beforeSend: scrub,
    beforeSendTransaction: scrub,
  });

export { captureRequestError };
