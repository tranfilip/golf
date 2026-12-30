/** Next.js runs this when the server starts and after each mistake there. For the page see instrumentation-client.ts. */
import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN && process.env.NEXT_RUNTIME === "nodejs") (await import("@/lib/report/server")).start();
}

export const onRequestError: Instrumentation.onRequestError = async (...what) => {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN && process.env.NEXT_RUNTIME === "nodejs") (await import("@/lib/report/server")).captureRequestError(...what);
};
