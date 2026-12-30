/**
 * The DSN as it can be used, or nothing. A wrong one must not go unnoticed: the kit of Sentry only says so in the console of each player and sends
 * nothing. What was there instead is never written out, it could be a key put into the wrong field.
 * @param tell gets what is wrong, for the log of the build
 */
export function usableDsn(value: string | undefined, tell: (what: string) => void): string {
  const dsn = value?.trim() ?? "";
  if (!dsn) return "";
  if (!/^https?:\/\/\w+@[\w.-]+(:\d+)?\/\d+$/.test(dsn)) {
    tell("NEXT_PUBLIC_SENTRY_DSN is not a DSN, so NO ERRORS WILL BE REPORTED. It has to look like https://<key>@o<number>.ingest.de.sentry.io/<project number>, see Sentry > Project Settings > Client Keys (DSN).");
    return "";
  }
  if (!/@[\w.-]+\.ingest\.de\.sentry\.io\//.test(dsn)) tell("NEXT_PUBLIC_SENTRY_DSN does not lead to the data centre in the EU (ingest.de.sentry.io), which the privacy policy promises.");
  return dsn;
}
