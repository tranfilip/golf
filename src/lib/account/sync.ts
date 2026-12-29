/** Keeps the device and the account the same. What is newer is decided in merge.ts, and when any of this may run in home.ts and save.ts. */
import { quiet } from "@/lib/quiet";
import { useSettings } from "@/lib/settings";
import { loadOutfit, loadSettings, type Best, type Finished } from "@/lib/storage";
import { useWardrobe } from "@/lib/wardrobe";
import { db } from "./client";
import { adopt, disown, markSent, readKept, saveOwner, writeKept } from "./kept";
import { merge, type Kept, type Missing } from "./merge";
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

async function fetchKept(): Promise<Kept> {
  const [bests, rounds, belongings] = await Promise.all([
    db.from("bests").select("course_id, strokes, played_on").throwOnError(),
    db.from("open_rounds").select("course_id, state, changed_at").throwOnError(),
    db.from("belongings").select("kind, value, changed_at").throwOnError(),
  ]);
  return {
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

/** A round that is over comes first. If the connection breaks after it, it is only still open elsewhere as well, but never lost. */
async function send(id: string, { history, best, rounds, belongings }: Missing): Promise<void> {
  try {
    const over = history.filter(isWhole);
    if (over.length)
      await db.from("rounds").upsert(
        over.map((r) => ({ id: r.id, course_id: r.courseId, scores: r.scores, pars: r.pars, finished_at: when(r.at) })),
        { onConflict: "id", ignoreDuplicates: true },
      ).throwOnError();
    markSent(new Set(history.map((r) => r.id)));
    const bests = Object.entries(best).filter(isBest);
    if (bests.length)
      await db.from("bests").upsert(bests.map(([id, b]) => ({ course_id: id, strokes: b.strokes, played_on: /^\d{4}-\d\d-\d\d$/.test(b.date) ? b.date : when(Date.now()).slice(0, 10) })), { onConflict: "user_id,course_id" }).throwOnError();
    const open = Object.entries(rounds).filter(([id]) => COURSE.test(id));
    if (open.length) await db.from("open_rounds").upsert(open.map(([id, r]) => ({ course_id: id, state: r.value, changed_at: when(r.at) })), { onConflict: "user_id,course_id" }).throwOnError();
    const things = Object.entries(belongings);
    if (things.length) await db.from("belongings").upsert(things.map(([kind, m]) => ({ kind, value: m.value, changed_at: when(m.at) })), { onConflict: "user_id,kind" }).throwOnError();
  } catch (error) {
    // The account has been deleted on another device.
    if ((error as { code?: string }).code === "23503") {
      disown(id);
      await db.auth.signOut({ scope: "local" });
    }
    throw error;
  }
}

function done({ id, email }: User): void {
  const now = Date.now();
  const { user, nickname } = useAccount.getState();
  saveOwner({ id, email, nickname: user?.id === id ? nickname : (loadOwner()?.nickname ?? null), at: now });
  useAccount.setState({ sync: "idle", at: now });
}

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
    const theirs = await fetchKept();
    // The page has something to do now, and the strip of cards must not wait for it.
    await quiet();
    if (!still() || !signedIn()) return useAccount.setState({ sync: "idle" }), false;
    // From here on nothing may come in between, or a change made meanwhile would be lost.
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
    await send(id, missing);
    done(player);
    return other;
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
  const { best, rounds, history } = readKept();
  await send(player.id, {
    history: history.filter((r) => !r.sent), belongings: {},
    best: best[courseId] ? { [courseId]: best[courseId] } : {},
    rounds: rounds[courseId] ? { [courseId]: rounds[courseId] } : {},
  });
  done(player);
}
