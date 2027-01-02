/** What search engines and previews of links get to know about a page. */
import type { Metadata } from "next";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { countOf, translate } from "@/i18n/text";
import { pathOf } from "./address";
import { countryName, placeName, titleOf, whereOf } from "./courses";
import { markOf } from "./files";
import type { Lang } from "./storage";

export const LANGS: Lang[] = ["cs", "en"];
export const courses = index as CourseSummary[];
export const courseOf = (id: string) => courses.find((c) => c.id === id);

/** The one address of the game. All others only lead here, and links and search engines must never see them, whatever Vercel says about its domains. */
export const SITE = "https://golfingers.app";
export const OG = { width: 1200, height: 630 };

const LOCALE: Record<Lang, string> = { cs: "cs_CZ", en: "en_GB" };

/** Courses abroad have the country in their name, a made up one may lie in none. */
function headOf(c: CourseSummary, lang: Lang): string {
  const title = titleOf(c, lang);
  if (!c.country) return title;
  const country = countryName(c.country, lang);
  return title.endsWith(country) ? title : `${title}, ${country}`;
}

export const pageTitle = (lang: Lang, c?: CourseSummary): string =>
  c ? `${headOf(c, lang)} | ${translate(lang, "app.name")}` : `${translate(lang, "app.name")}: ${translate(lang, "meta.title")}`;
/** For a page that changes its language while it is open. */
export const pageTitles = (c?: CourseSummary): Record<Lang, string> => ({ cs: pageTitle("cs", c), en: pageTitle("en", c) });

function describe(lang: Lang, c?: CourseSummary): string {
  if (!c) return translate(lang, "app.description");
  const abroad = c.name === c.city;
  return translate(lang, c.series ? "meta.fiction" : "meta.course", {
    name: abroad ? placeName(c.city, lang) : titleOf(c, lang),
    place: abroad && c.country ? `${placeName(c.region, lang)}, ${countryName(c.country, lang)}` : whereOf(c, lang),
    holes: countOf(lang, "holes", c.holes), par: c.par,
  });
}

/** The same page in all languages. A visitor who speaks none of them is served by the plain address, which looks at the browser. */
export const versions = (id?: string) => ({ ...Object.fromEntries(LANGS.map((l) => [l, pathOf(l, id)])), "x-default": pathOf("cs", id) });

export function pageMeta(lang: Lang, c?: CourseSummary): Metadata {
  const title = pageTitle(lang, c);
  const description = describe(lang, c);
  // Whoever shows links keeps the picture by its address, so a new one gets a new address.
  const image = { url: `/og/${lang}/${c?.id ?? "home"}.jpg?v=${markOf(`/img/${c?.id ?? "preview"}.webp`)}`, ...OG, type: "image/jpeg", alt: c ? headOf(c, lang) : translate(lang, "app.name") };
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: pathOf(lang, c?.id), languages: versions(c?.id) },
    openGraph: {
      type: "website", siteName: translate(lang, "app.name"), title, description, url: pathOf(lang, c?.id),
      locale: LOCALE[lang], alternateLocale: LANGS.filter((l) => l !== lang).map((l) => LOCALE[l]), images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
