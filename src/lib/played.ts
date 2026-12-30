/** Everything that has been played on this device and is in the account, in one shape: finished rounds, those begun anew and those still open. */
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { KEY, loadHistory, loadWritten, namesOf, read, type Dated } from "./storage";
import type { Round } from "@/game/rules";

const COURSES = new Map((index as CourseSummary[]).map((c) => [c.id, c]));

export type Played = {
  id: string; courseId: string; scores: readonly number[]; pars: readonly number[];
  /** Strokes of each hole, see game/log.ts. */
  log?: readonly string[];
  at: number;
  /** Whether all of the course has been played. */
  whole: boolean;
};

/** Holes that are over in a round that somebody may still go on with. */
export function openRound(courseId: string): Played | null {
  const course = COURSES.get(courseId);
  const r = read<Dated<Round>>(KEY.round(courseId));
  if (!course || r?.v !== 1 || !Array.isArray(r.scores) || !r.scores.length || r.scores.length >= course.holes) return null;
  return { id: courseId, courseId, scores: r.scores, pars: course.pars.slice(0, r.scores.length), log: loadWritten(courseId).log, at: r.at || Date.now(), whole: false };
}

/** The oldest first. */
export function loadPlayed(): Played[] {
  const over = loadHistory().filter((r) => r.scores.length === r.pars.length).map(({ id, courseId, scores, pars, log, at, cut }): Played => ({ id, courseId, scores, pars, log, at, whole: !cut }));
  const open = namesOf(KEY.round("")).flatMap((id) => openRound(id) ?? []);
  return [...over, ...open].sort((a, b) => a.at - b.at);
}
