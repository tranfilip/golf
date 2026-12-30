/** Keeps the device and the account the same. What is newer is decided in merge.ts, and when any of this may run in home.ts and save.ts. */
import { isLog } from "@/game/log";
import { quiet } from "@/lib/quiet";
import { useSettings } from "@/lib/settings";
import { HISTORY, loadAwards, loadBest, loadFinished, loadOutfit, loadSettings, type Awards, type Best, type Finished } from "@/lib/storage";
import { takeStock } from "@/lib/trophies";
import { useWardrobe } from "@/lib/wardrobe";
import { db } from "./client";
import { adopt, disown, markAwards, markSent, readKept, readOpen, saveOwner, writeKept } from "./kept";
import { merge, type InAccount, type Missing } from "./merge";
import { loadOwner, signedIn, useAccount, type User } from "./state";

type Json = Record<string, unknown>;
const at = (time: string) => Date.parse(time) || 0;
const when = (ms: number) => new Date(ms).toISOString();

async function who(): Promise<User | null> {
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? "" } : null;
}

/** Answers of a database that has not got the newest migration yet: it does not know a column or a table. */
const UNKNOWN = ["42703", "42P01", "PGRST204", "PGRST205"];
/** Null when the database cannot do that yet. Everything else goes on then, and this waits on the device. */
async function ifKnown<T>(ask: PromiseLike<T>): Promise<T | null> {
  try {
    return await ask;
  } catch (error) {
    if (UNKNOWN.includes((error as { code?: string }).code ?? "")) return null;
    throw error;
  }
}

/** Milliseconds that are asked for once more. A round that was sent at the same time could have come a little later than its own time says. */
const OVERLAP = 600_000;
/** Rounds from all devices, only those that have not been here yet. At most as many as a device keeps. */
async function fetchRounds(seen: string | undefined): Promise<{ history?: Finished[]; seen?: string }> {
  let ask = db.from("rounds").select("id, course_id, scores, pars, complete, log, finished_at, created_at");
  if (seen) ask = ask.gt("created_at", when(at(seen) - OVERLAP));
  const answer = await ifKnown(ask.order("finished_at", { ascending: false }).limit(HISTORY).throwOnError());
  if (!answer) return {};
  const rows = answer.data;
  return {
    history: rows.map((r): Finished => ({
      id: r.id as string, courseId: r.course_id as string, scores: r.scores as number[], pars: r.pars as number[],
      ...(r.log && { log: r.log as string[] }), ...(!r.complete && { cut: true }), at: at(r.finished_at), sent: true,
    })),
    seen: rows.reduce<string | undefined>((last, r) => (at(r.created_at) > at(last ?? "") ? (r.created_at as string) : last), seen),
  };
}
async function fetchAwards(): Promise<Awards | undefined> {
  const answer = await ifKnown(db.from("achievements").select("award, earned_at").throwOnError());
  return answer ? Object.fromEntries(answer.data.map((r) => [r.award as string, { at: at(r.earned_at), sent: true as const }])) : undefined;
}

/** @param seen see `Owner` */
async function fetchKept(id: string, seen: string | undefined): Promise<InAccount & { seen?: string; nickname: string | null }> {
  const [bests, rounds, belongings, profiles, over, awards] = await Promise.all([
    db.from("bests").select("course_id, strokes, played_on").throwOnError(),
    db.from("open_rounds").select("course_id, state, changed_at").throwOnError(),
    db.from("belongings").select("kind, value, changed_at").throwOnError(),
    db.from("profiles").select("nickname").eq("id", id).throwOnError(),
    fetchRounds(seen),
    fetchAwards(),
  ]);
  return {
    ...over, awards, nickname: (profiles.data[0]?.nickname as string | undefined) ?? null,
    best: Object.fromEntries(bests.data.map((r) => [r.course_id as string, { strokes: r.strokes as number, date: r.played_on as string }])),
    rounds: Object.fromEntries(rounds.data.map((r) => [r.course_id as string, { value: r.state as Json | null, at: at(r.changed_at) }])),
    belongings: Object.fromEntries(belongings.data.map((r) => [r.kind as string, { value: r.value as Json, at: at(r.changed_at) }])),
  };
}

const COURSE = /^[a-z0-9-]{1,40}$/;
const isBest = ([id, b]: [string, Best]) => COURSE.test(id) && b.strokes >= 1 && b.strokes <= 9999;
/** The database takes nothing else, and one bad row would hold up all the others. */
const isWhole = (r: Finished) =>
  COURSE.test(r.courseId) && r.scores.length > 0 && r.scores.length <= 36 && r.scores.length === r.pars.length &&
  r.scores.every((s) => Number.isInteger(s) && s >= 1 && s <= 999) && r.pars.every((p) => Number.isInteger(p) && p >= 3 && p <= 6);

const hasLog = (r: Finished) => r.log?.length === r.scores.length && r.log.every(isLog);
const AWARD = /^[a-z][a-z0-9-]{1,29}$/;

/** A round that is over comes first. If the connection breaks after it, it is only still open elsewhere as well, but never lost. */
async function send(id: string, { history, best, rounds, belongings, awards }: Missing): Promise<void> {
  try {
    const over = history.filter(isWhole);
    const sent = !over.length || await ifKnown(db.from("rounds").upsert(
      over.map((r) => ({ id: r.id, course_id: r.courseId, scores: r.scores, pars: r.pars, complete: !r.cut, log: hasLog(r) ? r.log : null, finished_at: when(r.at) })),
      { onConflict: "id", ignoreDuplicates: true },
    ).throwOnError());
    if (sent) markSent(new Set(history.map((r) => r.id)));
    const bests = Object.entries(best).filter(isBest);
    if (bests.length)
      await db.from("bests").upsert(bests.map(([id, b]) => ({ course_id: id, strokes: b.strokes, played_on: /^\d{4}-\d\d-\d\d$/.test(b.date) ? b.date : when(Date.now()).slice(0, 10) })), { onConflict: "user_id,course_id" }).throwOnError();
    const open = Object.entries(rounds).filter(([id]) => COURSE.test(id));
    if (open.length) await db.from("open_rounds").upsert(open.map(([id, r]) => ({ course_id: id, state: r.value, changed_at: when(r.at) })), { onConflict: "user_id,course_id" }).throwOnError();
    const things = Object.entries(belongings);
    if (things.length) await db.from("belongings").upsert(things.map(([kind, m]) => ({ kind, value: m.value, changed_at: when(m.at) })), { onConflict: "user_id,kind" }).throwOnError();
    const earned = Object.entries(awards).filter(([id]) => AWARD.test(id));
    if (earned.length && await ifKnown(db.from("achievements").upsert(earned.map(([award, a]) => ({ award, earned_at: when(a.at) })), { onConflict: "user_id,award" }).throwOnError())) markAwards(awards);
  } catch (error) {
    // The account has been deleted on another device.
    if ((error as { code?: string }).code === "23503") {
      disown(id);
      await db.auth.signOut({ scope: "local" });
    }
    throw error;
  }
}

/** @param seen see `Owner` */
function done({ id, email }: User, seen: string | undefined): void {
  const now = Date.now();
  const { user, nickname } = useAccount.getState();
  saveOwner({ id, email, nickname: user?.id === id ? nickname : (loadOwner()?.nickname ?? null), at: now, seen });
  useAccount.setState({ sync: "idle", at: now });
}

const unsent = (awards: Awards): Awards => Object.fromEntries(Object.entries(awards).filter(([, a]) => !a.sent));

/**
 * Everything in both directions. Only for the home page.
 * @param still whether nobody has gone on to play in the meantime
 * @returns whether something on this device has changed
 */
export async function syncAll(still: () => boolean): Promise<boolean> {
  const player = await who();
  if (!player || !still()) return false;
  const { id } = player;
  useAccount.setState({ sync: "busy" });
  try {
    const owner = loadOwner();
    const known = useAccount.getState().nickname;
    const { seen, nickname, ...theirs } = await fetchKept(id, owner?.id === id ? owner.seen : undefined);
    // The page has something to do now, and the strip of cards must not wait for it.
    await quiet();
    if (!still() || !signedIn()) return useAccount.setState({ sync: "idle" }), false;
    // From here on nothing may come in between, or a change made meanwhile would be lost.
    // It is on the button of the profile, and may have been changed on another device. One that has been saved here meanwhile is newer.
    if (useAccount.getState().nickname === known && nickname !== known) {
      useAccount.setState({ nickname });
      const now = loadOwner();
      if (now?.id === id) saveOwner({ ...now, nickname });
    }
    const before = loadOwner()?.id;
    const first = adopt(player);
    const own = readKept();
    const { kept, missing, changed } = merge(own, theirs, first, Date.now());
    if (changed) writeKept(kept, own);
    if (before !== id) saveOwner({ ...player, nickname: useAccount.getState().nickname, at: 0 });
    const other = changed || (before !== undefined && before !== id);
    if (other) {
      useSettings.setState(loadSettings());
      useWardrobe.setState((s) => ({ outfit: loadOutfit(s.earned) }));
    }
    // Rounds from another device, or from before there were achievements, may bring some.
    const { awards, more } = other || first ? takeStock() : { awards: {}, more: false };
    if (more) missing.awards = unsent(awards);
    await send(id, missing);
    done(player, seen);
    return other || more;
  } catch (error) {
    useAccount.setState({ sync: "failed" });
    throw error;
  }
}

/** Only what has just been played, between two holes. Nothing on the device changes. */
export async function sendRound(courseId: string): Promise<void> {
  const player = await who();
  // Whoever has just signed in has older things here, the home page takes care of them first.
  if (!player || loadOwner()?.id !== player.id) return;
  // Not the whole history: that would be a lot to read between two holes.
  const [best, round] = [loadBest()[courseId], readOpen(courseId)];
  await send(player.id, {
    history: loadFinished().filter((r) => !r.sent), belongings: {}, awards: unsent(loadAwards()),
    best: best ? { [courseId]: best } : {},
    rounds: round ? { [courseId]: round } : {},
  });
  done(player, loadOwner()?.seen);
}
