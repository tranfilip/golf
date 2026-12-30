/** The connection to Supabase. Comes only for those who are signed in or are about to be, nobody else ever runs any of it. */
import { AuthError, createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { ADDRESS, PUBLIC_KEY, SESSION } from "./config";
import { gate } from "./gate";
import { useAccount, type Trouble } from "./state";

const NO_HOLE = "Nothing goes to the account while a hole is being played.";

export const db = createClient(ADDRESS, PUBLIC_KEY, {
  auth: {
    storageKey: SESSION, flowType: "pkce",
    // back.ts has taken it out of the address before anybody else could read it.
    detectSessionInUrl: false,
    // That one would look at the clock all the time, also during a hole. Whoever asks for something gets a new key when the old one is over.
    autoRefreshToken: false,
  },
  // A second try could come during a hole.
  db: { retry: false },
  global: {
    fetch: (address, init) => {
      if (!gate.open) return Promise.reject(new TypeError(NO_HOLE));
      // Whoever drops the answer with a new key would have to sign in again. It is small and comes to its end.
      const keys = String(address instanceof Request ? address.url : address).startsWith(`${ADDRESS}/auth/`);
      return fetch(address, keys ? init : { ...init, signal: gate.signal });
    },
  },
});

// Also when that has happened in another tab, or when the account is not there any more.
db.auth.onAuthStateChange(() => useAccount.getState().init());

export function troubleOf(error: unknown): Trouble {
  const { code, status, message } = (error ?? {}) as { code?: string; status?: number; message?: string };
  if (navigator.onLine === false || isAuthRetryableFetchError(error) || /failed to fetch|load failed|networkerror/i.test(message ?? "")) return "offline";
  if (status === 429 || code?.startsWith("over_")) return "limit";
  if (code === "otp_expired" || code === "flow_state_expired" || code === "flow_state_not_found" || code === "bad_code_verifier" || (error as AuthError)?.name === "AuthPKCECodeVerifierMissingError") return "expired";
  if (code === "email_address_invalid" || code === "email_address_not_authorized" || code === "validation_failed") return "email";
  // The answers of the database: the name is there already, or it is not allowed.
  if (code === "23505") return "taken";
  if (code === "23514") return "nickname";
  // Changed less than a week ago, see `limit_nickname` in supabase/migrations.
  if (code === "NK001") return "early";
  return "other";
}
