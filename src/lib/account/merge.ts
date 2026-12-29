/**
 * Brings together what is on this device and what is in the account. Only numbers and rules, nothing is read or written here.
 * The better score wins, and of everything else what has been changed last. A round that has been played to its end is never lost.
 */
import type { Best, Finished } from "@/lib/storage";

/** Something as it was at some moment, in milliseconds. 0 stands for some time before there were accounts. */
export type Mark<T> = { value: T; at: number };
type Json = Record<string, unknown>;
/** Null is a round that is over. */
export type OpenRound = Mark<Json | null>;
export type Kind = "outfit" | "settings";
export const KINDS: readonly Kind[] = ["outfit", "settings"];

export type Kept = {
  best: Record<string, Best>;
  rounds: Record<string, OpenRound>;
  belongings: Partial<Record<Kind, Mark<Json>>>;
};
export type OnDevice = Kept & { history: Finished[] };
/** What the account does not have yet. */
export type Missing = Kept & { history: Finished[] };

/** The graphics belong to the device: what a computer can do would make a phone stutter. */
const OWN = "quality";

const better = (a: Best, b: Best) => a.strokes < b.strokes;
/** How far a round has come. */
const progress = (round: Json | null) => (round ? (Array.isArray(round.scores) ? round.scores.length : 0) * 1000 + (Number(round.strokes) || 0) : -1);

/** Whether the round on this device goes on and not the one from the account. */
function mine(own: OpenRound, theirs: OpenRound, first: boolean): boolean {
  // Whoever has only just signed in has not finished this very round elsewhere.
  if (own.value && !theirs.value && (first || !own.at)) return true;
  if (own.value && theirs.value && !own.at) return progress(own.value) > progress(theirs.value);
  return own.at > theirs.at;
}

/**
 * @param first whether these two meet for the first time
 * @returns what the device should have, what the account should get, and whether anything on the device changes
 */
export function merge(own: OnDevice, theirs: Kept, first: boolean, now: number): { kept: OnDevice; missing: Missing; changed: boolean } {
  const kept: OnDevice = { best: { ...own.best }, rounds: { ...own.rounds }, belongings: { ...own.belongings }, history: own.history };
  const missing: Missing = { best: {}, rounds: {}, belongings: {}, history: own.history.filter((r) => !r.sent) };
  let changed = false;

  for (const id of new Set([...Object.keys(own.best), ...Object.keys(theirs.best)])) {
    const [a, b] = [own.best[id], theirs.best[id]];
    if (a && (!b || better(a, b))) missing.best[id] = a;
    else if (b && (!a || better(b, a))) [kept.best[id], changed] = [b, true];
  }

  for (const id of new Set([...Object.keys(own.rounds), ...Object.keys(theirs.rounds)])) {
    const [a, b] = [own.rounds[id], theirs.rounds[id]];
    if (a && !b) {
      if (a.value) missing.rounds[id] = a;
    } else if (a && b && a.at !== b.at && mine(a, b, first)) {
      // The account goes by the time, so a round that wins for another reason has to be the newest one from now on.
      const round = a.at > b.at ? a : { ...a, at: now };
      if (round !== a) [kept.rounds[id], changed] = [round, true];
      missing.rounds[id] = round;
    } else if (b && (a ? a.at !== b.at : b.value)) [kept.rounds[id], changed] = [b, true];
  }

  for (const kind of KINDS) {
    const [a, b] = [own.belongings[kind], theirs.belongings[kind]];
    if (a && (!b || a.at > b.at)) {
      const { [OWN]: _, ...value } = a.value;
      missing.belongings[kind] = { value, at: a.at };
    } else if (b && (!a || b.at > a.at)) {
      const { [OWN]: _, ...value } = b.value;
      const level = a?.value[OWN];
      [kept.belongings[kind], changed] = [{ value: level === undefined ? value : { ...value, [OWN]: level }, at: b.at }, true];
    }
  }
  return { kept, missing, changed };
}
