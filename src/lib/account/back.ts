/**
 * What a link from an e-mail brings with it. It is a key to the account that works once, so it is taken out of the address before
 * anything else on the page runs: neither the statistics nor the history of the browser get to see it.
 */
import { ACCOUNTS } from "./config";

export type Back = { hash: string } | { code: string } | { failed: string };
let back: Back | null = null;

/** Names in an address that belong to signing in. */
const OURS = ["token_hash", "type", "code", "error", "error_code", "error_description", "sb"];

export function readBack(address: URL): Back | null {
  const inHash = new URLSearchParams(address.hash.slice(1));
  const get = (name: string) => inHash.get(name) ?? address.searchParams.get(name);
  const [hash, code, error] = [get("token_hash"), get("code"), get("error_code") ?? get("error")];
  return hash ? { hash } : code ? { code } : error ? { failed: error } : null;
}

/** For the very start of the page, see instrumentation-client.ts. */
export function catchBack(): void {
  // Links lead only to the home page.
  if (!ACCOUNTS || !/^\/(en\/?)?$/.test(location.pathname)) return;
  const address = new URL(location.href);
  back = readBack(address);
  if (!back) return;
  for (const name of OURS) address.searchParams.delete(name);
  address.hash = "";
  history.replaceState(history.state, "", address.pathname + address.search);
}

export const cameBack = (): boolean => back !== null;
export function takeBack(): Back | null {
  const it = back;
  back = null;
  return it;
}
