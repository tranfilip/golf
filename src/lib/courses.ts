/** Searching and filtering of the courses on the home page. Countries and regions come from the courses, nothing about them is written down here. */
import type { CourseSummary, Series } from "@/game/course/types";
import type { Lang } from "./storage";

/** Small letters without accents, so that "celadna" finds Čeladná. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const LANGS: Lang[] = ["cs", "en"];
const names = new Map<string, string>();
/** Name of a country from its code, "CZ" is Česko or Czechia. */
export function countryName(code: string, lang: Lang): string {
  const key = `${lang} ${code}`;
  let name = names.get(key);
  if (!name) names.set(key, (name = new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code));
  return name;
}

type Placed = Pick<CourseSummary, "name" | "city" | "country" | "region" | "series">;
/** Courses of a series are made up. They have a filter of their own, those of the countries and regions are for places one can go to. */
export type Filter = { query: string; country: string | null; region: string | null; series: Series | null };
export const NO_FILTER: Filter = { query: "", country: null, region: null, series: null };

/** Every word has to appear in the name of the course, of the town or of the country, in any language of the game. */
export function findCourses<T extends Placed>(courses: readonly T[], { query, country, region, series }: Filter): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return courses.filter((c) => {
    if (series && c.series !== series) return false;
    if (country && (c.series || c.country !== country || (region && c.region !== region))) return false;
    const text = plain([c.name, c.city, ...LANGS.map((l) => countryName(c.country, l))].join(" "));
    return words.every((w) => text.includes(w));
  });
}

const distinct = (list: string[]) => [...new Set(list)];
const real = (courses: readonly Placed[]) => courses.filter((c) => !c.series);
/** Countries with a course, in the order of the courses. */
export const countriesOf = (courses: readonly Placed[]): string[] => distinct(real(courses).map((c) => c.country));
export const regionsOf = (courses: readonly Placed[], country: string): string[] => distinct(real(courses).filter((c) => c.country === country).map((c) => c.region));
export const seriesOf = (courses: readonly Placed[]): Series[] => [...new Set(courses.flatMap((c) => c.series ?? []))];
