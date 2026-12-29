/** Where the accounts live. The key is the public one, what it may do is decided by the rules of the database, see supabase/migrations. */
export const ADDRESS = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
export const PUBLIC_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
/** A build without them is the game as it is without accounts, the button does not even show. */
export const ACCOUNTS = ADDRESS !== "" && PUBLIC_KEY !== "";

/** Ways to sign in besides the e-mail. To add one, turn it on in Supabase and write it in here, for example "google" or "apple". */
export const PROVIDERS = [] as const satisfies readonly ("google" | "apple")[];

/** Where the browser keeps who is signed in. */
export const SESSION = "golfingers.auth";
