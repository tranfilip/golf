/** Searching and grouping of the courses on the home page. */
import type { CourseSummary } from "@/game/course/types";

/** Small letters without accents, so that "celadna" finds Čeladná. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

type Named = Pick<CourseSummary, "name" | "city">;

/** Every word has to appear in the name of the course or of the town. */
export function findCourses<T extends Named>(courses: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return courses.filter((c) => {
    const text = plain(`${c.name} ${c.city}`);
    return words.every((w) => text.includes(w));
  });
}

/** Keeps the order of the courses, a region stands where its first course does. */
export function groupByRegion<T extends { region: string }>(courses: T[]): { region: string; courses: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const c of courses) groups.set(c.region, [...(groups.get(c.region) ?? []), c]);
  return [...groups].map(([region, list]) => ({ region, courses: list }));
}
