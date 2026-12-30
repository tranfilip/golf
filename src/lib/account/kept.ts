/** Everything on this device that belongs to the player, all of it at once. */
import { KEY, loadAwards, loadBest, loadFinished, loadHistory, namesOf, read, saveAwards, saveHistory, write, type Awards, type Finished } from "@/lib/storage";
import { KINDS, type Mark, type OnDevice, type OpenRound } from "./merge";
import { loadOwner, type Owner, type User } from "./state";

type Json = Record<string, unknown>;
const isPlain = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

function marked(key: string): Mark<Json> | null {
  const saved = read<unknown>(key);
  if (!isPlain(saved)) return null;
  const { at, ...value } = saved;
  return { value, at: typeof at === "number" && Number.isFinite(at) ? at : 0 };
}

/** The round on a course as the account wants it. */
export function readOpen(courseId: string): OpenRound | null {
  const round = marked(KEY.round(courseId));
  return round && { value: round.value.v === 1 ? round.value : null, at: round.at };
}

export function readKept(): OnDevice {
  const rounds: OnDevice["rounds"] = {};
  for (const id of namesOf(KEY.round(""))) {
    const round = readOpen(id);
    if (round) rounds[id] = round;
  }
  const belongings: OnDevice["belongings"] = {};
  for (const kind of KINDS) belongings[kind] = marked(KEY[kind]) ?? undefined;
  return { best: loadBest(), rounds, belongings, history: loadHistory(), awards: loadAwards() };
}

/** Writes only what is not there already. */
export function writeKept(now: OnDevice, was: OnDevice = readKept()): void {
  if (now.best !== was.best) write(KEY.best, now.best);
  for (const [id, { value, at }] of Object.entries(now.rounds)) if (was.rounds[id] !== now.rounds[id]) write(KEY.round(id), { ...(value ?? { v: 0 }), at });
  for (const kind of KINDS) {
    const mark = now.belongings[kind];
    if (mark && mark !== was.belongings[kind]) write(KEY[kind], { ...mark.value, at: mark.at });
  }
  if (now.history !== was.history) saveHistory(now.history);
  // What has been put aside by an older version of the game has none.
  if (now.awards && now.awards !== was.awards) saveAwards(now.awards);
}

/** The account has got these rounds. Others may have been finished in the meantime. */
export function markSent(ids: ReadonlySet<string>): void {
  if (!ids.size) return;
  const mark = (r: Finished): Finished => (ids.has(r.id) ? { ...r, sent: true } : r);
  // After a hole there is only a small list to be written, see `recordRound`.
  const fresh = loadFinished();
  if (fresh.filter((r) => ids.has(r.id)).length === ids.size) write(KEY.finished, fresh.map(mark));
  else saveHistory(loadHistory().map(mark));
}
/** The same for achievements. One of them may have got an earlier day meanwhile, then it goes there once more. */
export function markAwards(sent: Awards): void {
  const all = loadAwards();
  for (const [id, { at }] of Object.entries(sent)) if (all[id]?.at === at) all[id] = { at, sent: true };
  saveAwards(all);
}

export const saveOwner = (owner: Owner | null) => write(KEY.owner, owner);
const aside = (id: string) => `aside.${id}`;

/**
 * Whoever signs in gets a device with nothing but his or her own things on it. What belongs to the player before stays here, put aside,
 * until that one comes back. Two people who share a tablet never get each other's scores.
 * @returns whether these things have never been in any account, so that they go into this one
 */
export function adopt({ id, email }: User): boolean {
  const owner = loadOwner();
  if (!owner) return true;
  if (owner.id === id) return false;
  // The same person with a new account, the old one has been deleted on another device.
  if (email && owner.email === email) return disown(owner.id), true;
  const all = readKept();
  write(aside(owner.id), all);
  for (const round of Object.keys(all.rounds)) write(KEY.round(round), null);
  for (const key of [KEY.best, KEY.history, KEY.finished, KEY.awards, KEY.outfit]) write(key, null);
  // The settings stay as they are until the account has others.
  const settings = all.belongings.settings;
  if (settings) write(KEY.settings, { ...settings.value, at: 0 });
  const back = read<OnDevice>(aside(id));
  if (back) writeKept({ ...back, belongings: { ...(settings && { settings: { ...settings, at: 0 } }), ...back.belongings } });
  write(aside(id), null);
  saveOwner({ id, email, nickname: null, at: 0 });
  return false;
}

/** The account is gone. The scores stay on the device and belong to nobody, so a new account would get all of them. */
export function disown(id: string): void {
  write(aside(id), null);
  if (loadOwner()?.id !== id) return;
  saveOwner(null);
  saveHistory(loadHistory().map(({ sent: _, ...r }) => r));
  saveAwards(Object.fromEntries(Object.entries(loadAwards()).map(([id, { at }]) => [id, { at }])));
}
