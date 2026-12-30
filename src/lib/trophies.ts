/**
 * The achievements of the player on this device. Everything played so far is gone through once behind the loading screen. After
 * that only the hole that has just been finished is put to it, a moment after the ball is in and never during a stroke.
 */
import { create } from "zustand";
import type { Round } from "@/game/rules";
import { addHole, awardById, catchUp, earned, emptyTally, endRound, startRound, TIERS, type AwardId, type Tally } from "./awards";
import { loadPlayed, openRound, type Played } from "./played";
import { fileRounds, loadAwards, loadBest, saveAwards, type Awards } from "./storage";

const rank = (id: AwardId) => TIERS.indexOf(awardById(id)!.tier);

/** Milliseconds after the ball is in. The picture of that moment and saving the round come first. */
const AFTER = 700;

/** New achievements: those that nobody has been told of yet, and those of the round that is being played. */
export const useNews = create<{ waiting: readonly AwardId[]; round: readonly AwardId[] }>(() => ({ waiting: [], round: [] }));

/** Goes through all rounds and keeps what follows from them. For the pages, and before the first hole. */
export function takeStock(open: Played | null = null): { tally: Tally; awards: Awards; more: boolean } {
  const awards = loadAwards();
  const { tally, found } = catchUp(loadPlayed(), Object.keys(loadBest()), (id) => id in awards, open);
  const more = Object.keys(found).length > 0;
  for (const [id, at] of Object.entries(found)) awards[id] = { at };
  if (more) saveAwards(awards);
  return { tally, awards, more };
}

let tally = emptyTally();
let awards: Awards = {};
/** So many holes of the round are in the tally. */
let counted = 0;
let owed: { timer: ReturnType<typeof setTimeout>; look(): void } | null = null;

export const trophies = {
  /** A course is being opened. Behind the loading screen. */
  begin(courseId: string): void {
    trophies.now();
    fileRounds();
    const open = openRound(courseId);
    ({ tally, awards } = takeStock(open));
    counted = open?.scores.length ?? 0;
    useNews.setState({ waiting: [], round: [] });
  },

  /** The round begins from the first tee again. */
  anew(): void {
    trophies.now();
    startRound(tally);
    counted = 0;
    useNews.setState({ waiting: [], round: [] });
  },

  /** A hole is over. */
  hole({ courseId, scores }: Round, pars: readonly number[], log: readonly string[]): void {
    trophies.now();
    const look = () => {
      for (; counted < scores.length; counted++) addHole(tally, scores[counted], pars[counted], log[counted]);
      if (scores.length === pars.length) endRound(tally, courseId);
      // The rarest goes first: an ace is worth more than the first birdie that comes with it.
      const found = earned(tally, (id) => id in awards).sort((a, b) => rank(b) - rank(a));
      if (!found.length) return;
      const at = Date.now();
      for (const id of found) awards[id] = { at };
      // What the account has got in the meantime is known only on the disk.
      saveAwards((awards = { ...awards, ...loadAwards() }));
      useNews.setState((s) => ({ waiting: [...s.waiting, ...found], round: [...s.round, ...found] }));
    };
    owed = { timer: setTimeout(() => trophies.now(), AFTER), look };
  },

  /** Does at once what would be done a moment later. */
  now(): void {
    if (!owed) return;
    const { timer, look } = owed;
    owed = null;
    clearTimeout(timer);
    look();
  },
};
