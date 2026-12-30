/** The numbers of a player, worked out from the rounds each time somebody wants to see them. Nothing of it is ever stored. */
import { CLUBS, type ClubId } from "@/game/clubs";
import { readHole, type HoleLog } from "@/game/log";
import { scoreKey } from "@/game/rules";
import { Surf } from "@/game/surface";
import type { Played } from "./played";

/** Null stands for all courses. `since` is a moment in milliseconds, 0 for all the time there is. */
export type Choice = { courseId: string | null; since: number };

/** How many of so many. */
export type Share = { n: number; of: number };
/** A total and how many it is made of. */
type Sum = { sum: number; n: number };
export const mean = ({ sum, n }: Sum): number | null => (n ? sum / n : null);

export const RESULTS = ["eagle", "birdie", "par", "bogey", "worse"] as const;
export type Result = (typeof RESULTS)[number];

export type Score = { strokes: number; toPar: number };
export type CourseStats = { courseId: string; rounds: number; best: Score; mean: Score };
export type ClubStats = { club: ClubId; used: number; length: Sum };
export type Point = { id: string; courseId: string; at: number } & Score;
export type Stats = {
  rounds: number; holes: number;
  /** By the score to par, so that courses with more or fewer holes can stand next to each other. */
  best: Point | null; mean: Score | null;
  aces: number; results: Record<Result, number>;
  /** Strokes on holes with a par of 3, 4 and 5. */
  byPar: Record<3 | 4 | 5, Sum>;
  /** Holes of which the strokes are known. All that follows is about them only. */
  logged: number;
  fairways: Share; greens: Share; putts: Sum;
  /** Metres. */
  drive: number; putt: number;
  water: Share; out: Share;
  courses: CourseStats[]; clubs: ClubStats[];
  /** Whole rounds, the oldest first. */
  trend: Point[];
};

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** On the green with two putts left for a par. */
export function inRegulation(hole: HoleLog, par: number): boolean {
  let strokes = 0;
  for (const s of hole.strokes) {
    strokes += s.end === "water" || s.end === "out" ? 2 : 1;
    if (strokes > par - 2) return false;
    if (s.end === "holed" || s.to === Surf.Green) return true;
  }
  return false;
}
/** Strokes on the green. */
export const puttsOn = (hole: HoleLog): number => hole.strokes.filter((s) => s.from === Surf.Green).length;
/** Length of a stroke from the tee of a longer hole, if the ball has stayed on the course. Null on a par 3. */
export function driveOn(hole: HoleLog, par: number): number | null {
  const [first] = hole.strokes;
  return par > 3 && first.from === Surf.Tee && (first.end === "rest" || first.end === "holed") ? first.length : null;
}
/** The putt that has ended the hole, null if it was another stroke. */
export function lastPutt(hole: HoleLog): number | null {
  const s = hole.strokes[hole.strokes.length - 1];
  return s.club === "putter" && s.end === "holed" ? s.length : null;
}

export function statsOf(all: readonly Played[], { courseId, since }: Choice): Stats {
  const played = all.filter((r) => (!courseId || r.courseId === courseId) && r.at >= since);
  const s: Stats = {
    rounds: 0, holes: 0, best: null, mean: null, aces: 0, results: { eagle: 0, birdie: 0, par: 0, bogey: 0, worse: 0 },
    byPar: { 3: { sum: 0, n: 0 }, 4: { sum: 0, n: 0 }, 5: { sum: 0, n: 0 } }, logged: 0,
    fairways: { n: 0, of: 0 }, greens: { n: 0, of: 0 }, putts: { sum: 0, n: 0 }, drive: 0, putt: 0, water: { n: 0, of: 0 }, out: { n: 0, of: 0 },
    courses: [], clubs: [], trend: [],
  };
  const clubs = new Map<ClubId, ClubStats>(CLUBS.map((c) => [c.id, { club: c.id, used: 0, length: { sum: 0, n: 0 } }]));
  const courses = new Map<string, Point[]>();
  for (const r of played) {
    if (r.whole) {
      const strokes = sum(r.scores);
      const point: Point = { id: r.id, courseId: r.courseId, at: r.at, strokes, toPar: strokes - sum(r.pars) };
      s.trend.push(point);
      courses.set(r.courseId, [...(courses.get(r.courseId) ?? []), point]);
      if (!s.best || point.toPar < s.best.toPar) s.best = point;
    }
    r.scores.forEach((score, i) => {
      const par = r.pars[i];
      const key = scoreKey(score, par);
      s.holes++;
      if (key === "ace") s.aces++;
      const d = score - par;
      s.results[d <= -2 ? "eagle" : d === -1 ? "birdie" : d === 0 ? "par" : d === 1 ? "bogey" : "worse"]++;
      const kind = s.byPar[par as 3 | 4 | 5];
      if (kind) kind.sum += score, kind.n++;
      const hole = readHole(r.log?.[i], score);
      if (!hole) return;
      s.logged++;
      if (par > 3) {
        s.fairways.of++;
        const { to, end } = hole.strokes[0];
        if (to === Surf.Fairway || to === Surf.Green || end === "holed") s.fairways.n++;
      }
      s.greens.of++;
      if (inRegulation(hole, par)) s.greens.n++;
      s.putts.sum += puttsOn(hole);
      s.putts.n++;
      s.drive = Math.max(s.drive, driveOn(hole, par) ?? 0);
      s.putt = Math.max(s.putt, lastPutt(hole) ?? 0);
      for (const stroke of hole.strokes) {
        s.water.of++;
        s.out.of++;
        if (stroke.end === "water") s.water.n++;
        if (stroke.end === "out") s.out.n++;
        const club = clubs.get(stroke.club)!;
        club.used++;
        // How far a ball has got that is lost says nothing about the club.
        if (stroke.end === "rest" || stroke.end === "holed") club.length.sum += stroke.length, club.length.n++;
      }
    });
  }
  const average = (points: Point[]): Score => ({ strokes: sum(points.map((p) => p.strokes)) / points.length, toPar: sum(points.map((p) => p.toPar)) / points.length });
  s.rounds = s.trend.length;
  if (s.rounds) s.mean = average(s.trend);
  s.courses = [...courses].map(([id, points]) => ({ courseId: id, rounds: points.length, best: points.reduce((a, b) => (b.strokes < a.strokes ? b : a)), mean: average(points) })).sort((a, b) => b.rounds - a.rounds);
  s.clubs = [...clubs.values()].filter((c) => c.used);
  return s;
}
