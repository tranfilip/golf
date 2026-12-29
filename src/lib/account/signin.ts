/** Everything a player does with the account itself. Each of these throws a `Trouble` when it does not work. */
import { pathOf } from "@/lib/address";
import type { Lang } from "@/lib/storage";
import type { Back } from "./back";
import { db, troubleOf } from "./client";
import { disown, saveOwner } from "./kept";
import { loadOwner, useAccount } from "./state";
import { syncAll } from "./sync";

/** The longest wait for the last changes to be sent before somebody signs out, in milliseconds. */
const LAST = 4000;

async function or<T extends { error: unknown }>(ask: PromiseLike<T>): Promise<T> {
  const answer = await Promise.resolve(ask).catch((error: unknown) => ({ error }) as T);
  if (answer.error) throw troubleOf(answer.error);
  return answer;
}
const home = (lang: Lang) => location.origin + pathOf(lang);

/** Sends a code, and a link in case the code does not work. Whoever has no account gets one with it. */
export const sendLink = (email: string, lang: Lang) => or(db.auth.signInWithOtp({ email, options: { emailRedirectTo: home(lang) } }));

/** For a game that has been installed on an iPhone: a link would open in Safari, which knows nothing of it. */
export const useCode = (email: string, token: string) => or(db.auth.verifyOtp({ email, token, type: "email" }));

/** Comes back with `?code=` to the home page, just like a link from an e-mail. */
export const signInWith = (provider: "google" | "apple", lang: Lang) => or(db.auth.signInWithOAuth({ provider, options: { redirectTo: home(lang) } }));

/** Finishes what a link or a provider has begun. */
export async function comeBack(back: Back): Promise<void> {
  if ("failed" in back) throw back.failed === "otp_expired" ? "expired" : "other";
  await or("hash" in back ? db.auth.verifyOtp({ token_hash: back.hash, type: "email" }) : db.auth.exchangeCodeForSession(back.code));
}

/** The scores stay on this device and still belong to the same player, see `adopt`. */
export async function leave(): Promise<void> {
  await Promise.race([syncAll(() => true).catch(() => {}), new Promise((done) => setTimeout(done, LAST))]);
  // This works without a connection too.
  await db.auth.signOut({ scope: "local" });
  useAccount.getState().init();
}

/** Deletes the account with everything in it. */
export async function remove(): Promise<void> {
  const id = useAccount.getState().user?.id;
  await or(db.rpc("delete_account"));
  await db.auth.signOut({ scope: "local" }).catch(() => {});
  if (id) disown(id);
  useAccount.getState().init();
}

function keepName(id: string, nickname: string | null): void {
  useAccount.setState({ nickname });
  const owner = loadOwner();
  if (owner?.id === id) saveOwner({ ...owner, nickname });
}

export async function loadNickname(id: string): Promise<void> {
  const { data } = await or(db.from("profiles").select("nickname").eq("id", id).maybeSingle());
  keepName(id, (data?.nickname as string | undefined) ?? null);
}

export async function saveNickname(id: string, nickname: string): Promise<void> {
  await or(db.from("profiles").upsert({ id, nickname }));
  keepName(id, nickname);
}

export type Played = { id: string; courseId: string; strokes: number; par: number; at: number };
/** The last rounds in the account, from all devices. */
export async function loadPlayed(many: number): Promise<Played[]> {
  const { data } = await or(db.from("rounds").select("id, course_id, strokes, par, finished_at").order("finished_at", { ascending: false }).limit(many));
  return (data ?? []).map((r) => ({ id: r.id as string, courseId: r.course_id as string, strokes: r.strokes as number, par: r.par as number, at: Date.parse(r.finished_at as string) }));
}
