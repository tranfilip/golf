/** Names of the courses, and searching and filtering of them on the home page. Countries and regions come from the courses. */
import type { CourseSummary, Series } from "@/game/course/types";
import type { Lang } from "./storage";

/** Small letters without accents, so that "celadna" finds Čeladná. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const LANGS: Lang[] = ["cs", "en"];
/** Parts of the United Kingdom have no name in `Intl`, and nobody says the long name of the last one. All others know their names by themselves. */
const COUNTRIES: Record<string, Record<Lang, string>> = {
  "GB-SCT": { cs: "Skotsko", en: "Scotland" },
  "GB-NIR": { cs: "Severní Irsko", en: "Northern Ireland" },
  US: { cs: "USA", en: "USA" },
};
const names = new Map<string, string>();
/** Each of these takes a few milliseconds to make, and there are dozens of countries. */
const speakers = new Map<Lang, Intl.DisplayNames>();
function namesIn(lang: Lang): Intl.DisplayNames {
  let speaker = speakers.get(lang);
  if (!speaker) speakers.set(lang, (speaker = new Intl.DisplayNames([lang], { type: "region" })));
  return speaker;
}
/** Name of a country from its code, "CZ" is Česko or Czechia. */
export function countryName(code: string, lang: Lang): string {
  const key = `${lang} ${code}`;
  let name = names.get(key);
  if (!name) names.set(key, (name = COUNTRIES[code]?.[lang] ?? namesIn(lang).of(code) ?? code));
  return name;
}

/** Places whose Czech name is not the one that English has. */
const ENGLISH: Record<string, string> = {
  Paříž: "Paris", Andalusie: "Andalusia",
  Praha: "Prague", "Středočeský kraj": "Central Bohemia", "Jihočeský kraj": "South Bohemia", "Jihomoravský kraj": "South Moravia",
  "Moravskoslezský kraj": "Moravia-Silesia", "Karlovarský kraj": "Karlovy Vary Region", "Liberecký kraj": "Liberec Region",
  "Pardubický kraj": "Pardubice Region", "Plzeňský kraj": "Plzeň Region", "Ústecký kraj": "Ústí nad Labem Region",
  // Where the made up courses lie.
  "Jižní Čechy": "South Bohemia", "Jižní Morava": "South Moravia", Ostravsko: "Ostrava Region",
  "Pískovcové skály": "Sandstone rocks", "Hradní zřícenina": "Castle ruins", Krkonoše: "Giant Mountains", "Sopečný ostrov": "Volcanic island", "Nad mraky": "Above the clouds",
};
/** English names of the made up courses. Real ones go by the same name in every language. */
const MADE: Record<string, string> = {
  "Skalní město": "Rock City", Rybníky: "The Ponds", Vinice: "The Vineyards",
  "Krkonoše v zimě": "Giant Mountains in Winter", Halda: "The Slag Heap", "Hradní příkop": "Castle Moat", Sopka: "Volcano", "Nebeské ostrovy": "Sky Islands",
};
export const placeName = (place: string, lang: Lang): string => (lang === "en" && ENGLISH[place]) || place;

/** A place and the country around it. A made up place may lie in none. */
const placed = (place: string, country: string | undefined, lang: Lang): string => [placeName(place, lang), ...(country ? [countryName(country, lang)] : [])].join(", ");

type Named = Pick<CourseSummary, "name" | "city" | "country" | "region">;
/** Courses abroad go by the town and the country, "St Andrews, Skotsko", and never by the name of a club. */
const byPlace = (c: Named) => c.name === c.city;
export const titleOf = (c: Named, lang: Lang): string => (byPlace(c) ? placed(c.city, c.country, lang) : (lang === "en" && MADE[c.name]) || c.name);
/** Where a course lies, without what its title says already. */
export const whereOf = (c: Named, lang: Lang): string => (byPlace(c) ? placeName(c.region, lang) : placed(c.city, c.country, lang));

type Placed = Pick<CourseSummary, "name" | "city" | "country" | "region" | "series">;
/** Courses of a series are made up. They have a filter of their own, those of the countries and regions are for places one can go to. */
export type Filter = { query: string; country: string | null; region: string | null; series: Series | null };
export const NO_FILTER: Filter = { query: "", country: null, region: null, series: null };

/** Every word has to appear in the name of the course, of the town, of the region or of the country, in any language of the game. The region of a made up course is its series. */
export function findCourses<T extends Placed>(courses: readonly T[], { query, country, region, series }: Filter): T[] {
  const words = plain(query).split(/[\s,]+/).filter(Boolean);
  return courses.filter((c) => {
    if (series && c.series !== series) return false;
    if (country && (c.series || c.country !== country || (region && c.region !== region))) return false;
    const text = plain([c.name, ...LANGS.flatMap((l) => [titleOf(c, l), placeName(c.city, l), placeName(c.region, l), c.country ? countryName(c.country, l) : ""])].join(" "));
    return words.every((w) => text.includes(w));
  });
}

const distinct = (list: string[]) => [...new Set(list)];
const real = (courses: readonly Placed[]) => courses.filter((c) => !c.series);
/** Countries with a course, in the order of the courses. */
export const countriesOf = (courses: readonly Placed[]): string[] => distinct(real(courses).flatMap((c) => c.country ?? []));
/** Regions of a country with a course. */
export const regionsOf = (courses: readonly Placed[], country: string): string[] => distinct(real(courses).filter((c) => c.country === country).map((c) => c.region));
export const seriesOf = (courses: readonly Placed[]): Series[] => [...new Set(courses.flatMap((c) => c.series ?? []))];
