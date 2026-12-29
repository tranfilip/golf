/** Everything a player does with the account itself. Each of these throws a `Trouble` when it does not work. */
import { pathOf } from "@/lib/address";
import type { Lang } from "@/lib/storage";
import type { Back } from "./back";
import { db, troubleOf } from "./client";
import type { Provider } from "./config";
import { disown, saveOwner } from "./kept";
import { firstName, proposeNickname, rivalsOf } from "./nickname";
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

/** Leaves the game and comes back with `?code=` to the very page it has left, also in a preview of a pull request. See back.ts for the rest. */
export async function signInWith(provider: Provider): Promise<void> {
  // Without a connection the game would be gone and an error of the browser there instead.
  if (navigator.onLine === false) throw "offline";
  await or(db.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname + location.search } }));
}

/** Finishes what a link or a provider has begun. */
export async function comeBack(back: Back): Promise<void> {
  // Links from e-mails bring a hash, so everything else has begun at a provider. Whoever says no there comes back with an error.
  if ("failed" in back) throw back.failed === "otp_expired" ? "expired" : "provider";
  if ("hash" in back) return void (await or(db.auth.verifyOtp({ token_hash: back.hash, type: "email" })));
  await or(db.auth.exchangeCodeForSession(back.code)).catch((trouble) => {
    throw trouble === "offline" || trouble === "limit" ? trouble : "provider";
  });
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

export async function loadNickname(id: string): Promise<string | null> {
  const { data } = await or(db.from("profiles").select("nickname").eq("id", id).maybeSingle());
  const nickname = (data?.nickname as string | undefined) ?? null;
  keepName(id, nickname);
  return nickname;
}

/** A free nickname made of the first name that Google has sent, null if there is none. Nothing is saved, that is up to the player. */
export async function suggestNickname(): Promise<string | null> {
  const { data } = await or(db.auth.getSession());
  const first = firstName(data.session?.user.user_metadata);
  if (!first) return null;
  const { data: rivals } = await or(db.from("profiles").select("nickname").filter("nickname", "match", rivalsOf(first)));
  return proposeNickname(first, (rivals ?? []).map((r) => r.nickname as string));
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
